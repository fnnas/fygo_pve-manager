Ext.define('PVE.qemu.HardwareSimulation', {
    extend: 'Ext.tab.Panel',
    alias: 'widget.pveHardwareSimulation',

    initComponent: function () {
        const me = this;
        const canEdit = Ext.state.Manager.get('GuiCap').vms['VM.Config.HWType'];
        const text = Ext.String.htmlEncode;
        const info = Ext.create('Ext.toolbar.TextItem');
        const range = Ext.create('Ext.toolbar.TextItem');
        const natural = new Intl.Collator('en', { numeric: true });
        const deviceRank = (cap) => cap.type === 'rtc' ? 0 : cap.type === 'pm1' ? 1 : cap.space === 'cpu' ? 2 : 3;
        const channelRank = { fan: 1, pwm: 2, temperature: 3, voltage: 4 };
        const inputs = Ext.create('Ext.data.Store', {
            fields: ['id', 'device', 'name', 'reading', 'input', 'details', 'cap', 'state'],
            sorters: [{ sorterFn: (a, b) => {
                const x = a.data.cap;
                const y = b.data.cap;
                return deviceRank(x) - deviceRank(y) || natural.compare(x.device, y.device) ||
                    (channelRank[x.type] ?? 5) - (channelRank[y.type] ?? 5) ||
                    (x.channel ?? 0) - (y.channel ?? 0) || natural.compare(a.id, b.id);
            } }],
        });
        const events = Ext.create('Ext.data.Store', {
            fields: ['component', 'seq', 'time', 'device', 'kind', 'index', 'source', 'previous', 'value'],
        });
        const names = {
            'cpu-fan': gettext('CPU fan'),
            'system-fan': gettext('System fan'),
            'board-temperature': gettext('Board temperature'),
            'cpu-temperature': gettext('CPU temperature'),
            'reboot-button': gettext('Reboot button'),
            'reset-button': gettext('Reset button'),
            'power-button': gettext('Power button'),
            'power-restore': gettext('Power restore'),
            beeper: gettext('Beeper'),
            alarm: gettext('RTC alarm'),
        };
        const enabled = (v) => v === null ? '?' : v ? gettext('Yes') : gettext('No');
        const unit = (c, v) => {
            if (v === undefined || v === null) {
                return '—';
            }
            return c.unit === 'm°C' ? v / 1000 + ' °C' : String(v) + (c.unit ? ' ' + c.unit : '');
        };
        const componentLabel = (id, cap) => {
            if (cap.type === 'led') {
                const labels = {
                    status: gettext('Status'), network: gettext('Network'), power: gettext('Power'),
                    blue: gettext('Blue'), red: gettext('Red'), white: gettext('White'),
                };
                const [role, color] = [cap.role, cap.color];
                const label = role?.startsWith('disk-') ? gettext('Disk bay') + ' ' + role.slice(5) : labels[role];
                return label && labels[color] ? label + ' · ' + labels[color] : id;
            }
            if (cap.type === 'pm1') {
                return gettext('PM1 RTC wake');
            }
            if (cap.type === 'rtc') {
                return gettext('RTC alarm');
            }
            return names[id] || id;
        };
        const componentName = (id, cap = {}) => {
            const raw = cap.property || id;
            const label = componentLabel(id, cap);
            const parts = [raw];
            if (label !== raw) {
                parts.push(label);
            }
            if (cap.diskSlots?.length) {
                parts.push(gettext('Disk bay') + ' ' + cap.diskSlots.join(', '));
            }
            return parts.join(' · ');
        };
        const kinds = {
            alarm: gettext('RTC alarm'), 'pm1-en': gettext('PM1 enable write'),
            'pm1-sts': gettext('PM1 status clear'), beep: gettext('Beep frequency'),
            'duration-ms': gettext('Beep duration (ms)'), register: gettext('Register write'),
            reset: gettext('Reset'), rpm: gettext('Fan speed'), hwm: gettext('Sensor register'),
            temperature: gettext('Temperature'), voltage: gettext('Voltage'),
            gpio: gettext('GPIO input'), sio: gettext('Super I/O register'),
        };
        const sources = {
            external: gettext('External input'), guest: gettext('Guest'),
            system: gettext('System'), timer: gettext('Timer'),
        };
        const row = (id, cap, state) => {
            const item = {
                id, cap, state, name: componentName(id, cap), device: cap.device,
                input: unit(cap, state.input), reading: unit(cap, state.value),
                details: state.raw === undefined ? '' : '0x' + state.raw.toString(16),
            };
            if (cap.type === 'rtc') {
                item.reading = state.enabled ? gettext('Enabled') : gettext('Disabled');
                item.details = PVE.qemu.RtcAlarm.details(state);
            } else if (cap.type === 'fan') {
                const mode = state.mode === 'auto' ? gettext('Automatic') : gettext('Manual');
                item.details += ' · PWM ' + state.pwm;
                if (state.curve) {
                    item.details += ' (' + mode + ') · ' + state.curve.join(', ');
                }
            } else if (cap.type === 'temperature' && state.limits) {
                item.details += ' · ' + state.limits.join(', ');
            } else if (cap.type === 'beeper') {
                item.reading = cap.space === 'apm' ? gettext('Events')
                    : cap.space ? enabled(state.value) : item.reading + ' Hz';
                if (state.completed) {
                    item.details = gettext('Last beep') + ' #' + state.completed + ' · ' +
                        state['last-hz'] + ' Hz · ' + state['last-ms'] + ' ms';
                }
            } else if (['led', 'button', 'power-restore', 'pm1'].includes(cap.type)) {
                item.reading = enabled(state.value);
                if (state.duration !== undefined) {
                    item.details += ' · ' + state.duration + ' ms';
                }
            }
            return item;
        };
        let generation = 0;
        let busy = false;
        let writing = false;
        const pageSize = 100;
        // A fast restart may happen between polls. Older nodes only expose
        // the high-water mark. History and audio poll at different rates.
        const streamChanged = (stream, page) => {
            const changed = page.instance !== undefined && stream.instance !== undefined &&
                page.instance !== stream.instance;
            const restarted = changed || page.latest < stream.latest;
            stream.instance = page.instance ?? stream.instance;
            stream.latest = page.latest;
            return restarted;
        };
        let historyStream = {};
        let cursor = 0;
        let pageEnd;
        let pages = [0];
        const request = (path, method, params, success, failure) => {
            Proxmox.Utils.API2Request({
                url: me.baseUrl + path, method, params,
                success: (res) => {
                    if (!me.destroyed) {
                        success(res.result.data);
                    }
                },
                failure: (res) => {
                    if (!me.destroyed) {
                        failure(res.htmlStatus, res.result?.message);
                    }
                },
            });
        };
        // A short tone can begin and end between two status snapshots.
        // Follow guest transitions with a cursor independent of the history grid.
        let audio;
        const listen = Ext.create('Ext.button.Button', {
            text: gettext('Listen to beeper'),
            enableToggle: true,
            hidden: true,
            toggleHandler: (button, pressed) => {
                audio?.close();
                audio = undefined;
                if (!pressed) {
                    return;
                }
                const fail = (message) => {
                    button.toggle(false);
                    Ext.Msg.alert(gettext('Error'), text(message));
                };
                try {
                    const ctx = new window.AudioContext();
                    audio = ctx;
                    const tone = ctx.createOscillator();
                    const volume = ctx.createGain();
                    volume.gain.value = 0;
                    tone.connect(volume);
                    volume.connect(ctx.destination);
                    tone.start();
                    const audioStream = {};
                    let after;
                    let offset;
                    let scheduledUntil = 0;
                    let lastGuestTime;
                    const resetPlayback = () => {
                        tone.frequency.cancelScheduledValues(0);
                        volume.gain.cancelScheduledValues(0);
                        volume.gain.value = 0;
                        offset = undefined;
                        scheduledUntil = 0;
                        lastGuestTime = undefined;
                    };
                    const poll = () => {
                        if (audio !== ctx) {
                            return;
                        }
                        if (!me.isVisible(true) || document.hidden) {
                            button.toggle(false);
                            return;
                        }
                        const params = {
                            device: 'speaker', kind: 'beep', after: after ?? 0,
                            limit: after === undefined ? 1 : 500,
                        };
                        request('/events', 'GET', params, (page) => {
                            if (audio !== ctx) {
                                return;
                            }
                            if (streamChanged(audioStream, page) || after === undefined || page.lost) {
                                resetPlayback();
                                after = page.latest;
                            } else {
                                const now = ctx.currentTime;
                                // The audio clock can pause while the VM keeps running.
                                // Allow normal polling jitter, and never move a queued sequence.
                                if (scheduledUntil <= now && offset !== undefined && page.items.length) {
                                    // Compare at the guest clock's millisecond resolution.
                                    const lead = page.items[0].time + (offset - now) * 1000;
                                    if (Math.round(lead) > 1000) {
                                        offset = undefined;
                                    }
                                }
                                for (const event of page.items) {
                                    // Loading a snapshot can rewind virtual time without
                                    // restarting QEMU or resetting its event sequence.
                                    if (event.source === 'system' ||
                                        (lastGuestTime !== undefined && event.time < lastGuestTime)) {
                                        resetPlayback();
                                    }
                                    if (event.source === 'system' && event.value === 0) {
                                        continue;
                                    }
                                    lastGuestTime = event.time;
                                    const seconds = event.time / 1000;
                                    const hz = event.value;
                                    const audible = hz >= 20 && hz <= 20000;
                                    // Clamping both edges of a late pulse to now would silence it.
                                    // Rebase on a late tone, but stop an overdue tone immediately.
                                    if (audible && (offset === undefined || seconds + offset < now)) {
                                        offset = now + 0.3 - seconds;
                                    }
                                    const at = offset === undefined ? now : Math.max(now, seconds + offset);
                                    if (audible) {
                                        tone.frequency.setValueAtTime(hz, at);
                                    }
                                    volume.gain.setValueAtTime(audible ? 0.06 : 0, at);
                                    scheduledUntil = at;
                                }
                                after = page.cursor;
                            }
                            // Waiting a full polling interval between buffered pages
                            // can stretch a single guest tone across multiple deadlines.
                            const more = after > params.after && after < page.latest;
                            Ext.defer(poll, more ? 1 : 250);
                        }, (message, reason) => {
                            if (audio !== ctx) {
                                return;
                            }
                            // The events poll can observe shutdown before the hardware index.
                            if (typeof reason === 'string' && /^VM \d+ is not running$/.test(reason.trim())) {
                                button.toggle(false);
                            } else {
                                // API2Request already encodes htmlStatus, unlike Web Audio errors.
                                fail(Ext.String.htmlDecode(message));
                            }
                        });
                    };
                    ctx.resume().then(poll).catch((err) => {
                        if (audio === ctx) {
                            fail(err.message);
                        }
                    });
                } catch (err) {
                    fail(err.message);
                }
            },
        });
        const updateListener = (caps) => {
            const available = caps.some((cap) => cap.device === 'speaker' && cap.type === 'beeper');
            if (!available) {
                listen.toggle(false);
            }
            listen.setVisible(available);
        };
        const operate = (id, action, value) => {
            if (writing || !canEdit) {
                return;
            }
            writing = true;
            const set = action === 'set';
            const path = '/components/' + encodeURIComponent(id) + (set ? '' : '/action');
            const params = set ? { value } : { action };
            if (action === 'pulse') {
                params.duration = value;
            }
            request(path, set ? 'PUT' : 'POST', params, () => {
                writing = false;
                refresh();
            }, (err) => {
                writing = false;
                Ext.Msg.alert(gettext('Error'), err);
            });
        };
        const edit = (record) => {
            const { id, cap, state } = record.data;
            if (!canEdit || !cap.writable || (cap.space === 'ec' && cap.type === 'button')) {
                return;
            }
            const pulse = cap.type === 'button';
            const field = Ext.create('Ext.form.field.Number', {
                fieldLabel: pulse ? gettext('Duration (s)') : cap.unit || gettext('Value'),
                minValue: pulse ? 1 : cap.min, maxValue: pulse ? 4294967295 : cap.max,
                value: pulse ? 1 : state.input ?? (state.raw & cap.max) >>> 0,
                validator: cap.type !== 'fan' ? undefined
                    : cap.space === 'ec' ? PVE.qemu.Board.validateECFanSpeed : PVE.qemu.Board.validateFanSpeed,
                allowBlank: false, allowDecimals: false,
            });
            const win = Ext.create('Ext.window.Window', {
                title: text(record.get('name')), modal: true, bodyPadding: 12,
                items: [field],
                buttons: [{
                    text: gettext('Apply'),
                    handler: () => {
                        if (field.isValid()) {
                            operate(id, pulse ? 'pulse' : 'set', field.getValue());
                            win.close();
                        }
                    },
                }],
            });
            win.mon(me, 'beforedestroy', () => win.close());
            win.show();
        };
        const control = (label, action, buttonOnly) => ({
            text: label, disabled: true, hidden: !canEdit, buttonOnly, editInput: !action,
            handler: () => {
                const rec = grid.getSelection()[0];
                if (rec) {
                    if (action) {
                        operate(rec.getId(), action);
                    } else {
                        edit(rec);
                    }
                }
            },
        });
        const grid = Ext.create('Ext.grid.Panel', {
            title: gettext('Current state'), store: inputs,
            viewConfig: { preserveScrollOnRefresh: true },
            tbar: [
                control(gettext('Set input / pulse')),
                control(gettext('Press'), 'press', true),
                control(gettext('Release'), 'release', true),
                control(gettext('Restore startup value'), 'restore'),
                {
                    text: gettext('Restore all inputs'), hidden: !canEdit, itemId: 'restoreAll',
                    disabled: true, handler: () => operate('all', 'restore'),
                },
            ],
            bbar: [info, '->', listen],
            columns: [
                { text: gettext('Component'), dataIndex: 'name', width: 225, cellWrap: true, renderer: text },
                { text: gettext('Device'), dataIndex: 'device', width: 145, cellWrap: true, renderer: text },
                { text: gettext('Input'), dataIndex: 'input', width: 110, renderer: text },
                { text: gettext('Reading'), dataIndex: 'reading', width: 115, renderer: text },
                { text: gettext('Details'), dataIndex: 'details', flex: 1, minWidth: 255, cellWrap: true,
                    renderer: (value) => text(value).replaceAll('\n', '<br>') },
            ],
            listeners: {
                itemdblclick: (view, record) => edit(record),
                selectionchange: (model, selection) => {
                    const cap = selection[0]?.get('cap');
                    grid.down('toolbar').items.each((btn) => {
                        if (btn.getItemId() !== 'restoreAll') {
                            btn.setDisabled(!cap?.writable ||
                                (cap.space === 'ec' && cap.type === 'button' && btn.editInput) ||
                                (btn.buttonOnly && cap.type !== 'button'));
                        }
                    });
                },
            },
        });
        const prev = Ext.create('Ext.button.Button', {
            text: gettext('Previous page'), disabled: true,
            handler: () => {
                if (busy || pages.length <= 1) {
                    return;
                }
                pageEnd = pages.pop();
                refresh();
            },
        });
        const next = Ext.create('Ext.button.Button', {
            text: gettext('Next page'), disabled: true,
            handler: () => {
                if (busy || cursor <= pages[pages.length - 1]) {
                    return;
                }
                pages.push(cursor);
                pageEnd = undefined;
                refresh();
            },
        });
        const device = Ext.create('Ext.form.field.Text', { emptyText: gettext('Device'), width: 160 });
        const kind = Ext.create('Ext.form.field.Text', { emptyText: gettext('Event type'), width: 130 });
        let filters = {};
        const history = Ext.create('Ext.grid.Panel', {
            title: gettext('Event history'), store: events,
            tbar: [device, kind, {
                text: gettext('Filter'),
                handler: () => {
                    filters = {};
                    for (const [key, field] of Object.entries({ device, kind })) {
                        if (field.getValue()) {
                            filters[key] = field.getValue();
                        }
                    }
                    pages = [0];
                    pageEnd = undefined;
                    refresh();
                },
            }, '-', prev, next],
            bbar: [range],
            columns: [
                { text: '#', dataIndex: 'seq', width: 85 },
                { text: gettext('Virtual time (ms)'), dataIndex: 'time', width: 140 },
                { text: gettext('Component'), dataIndex: 'component', renderer: text, width: 215, cellWrap: true },
                { text: gettext('Device'), dataIndex: 'device', renderer: text, minWidth: 135, flex: 1 },
                { text: gettext('Event type'), dataIndex: 'kind', minWidth: 160, flex: 1,
                    renderer: (v) => text(kinds[v] ? kinds[v] + ' · ' + v : v) },
                { text: gettext('Index'), dataIndex: 'index' },
                { text: gettext('Source'), dataIndex: 'source', renderer: (v) => text(sources[v] || v) },
                { text: gettext('Previous value'), dataIndex: 'previous' },
                { text: gettext('Value'), dataIndex: 'value' },
            ],
        });
        function refresh() {
            if (me.destroyed || !me.isVisible(true)) {
                return;
            }
            const serial = ++generation;
            busy = true;
            prev.disable();
            next.disable();
            const clear = (msg) => {
                if (serial === generation) {
                    inputs.removeAll();
                    events.removeAll();
                    listen.toggle(false);
                    listen.hide();
                    grid.down('#restoreAll').disable();
                    prev.disable();
                    next.disable();
                    info.setText(msg);
                    range.setText(msg);
                    busy = false;
                }
            };
            request('', 'GET', {}, (result) => {
                if (serial !== generation) {
                    return;
                }
                if (!result.running || !Object.keys(result.capabilities).length) {
                    pages = [0];
                    pageEnd = undefined;
                    historyStream = {};
                    clear(result.running ? gettext('No simulated hardware') : gettext('VM is stopped'));
                } else if (me.getActiveTab() === history) {
                    updateListener(Object.values(result.capabilities));
                    const after = pages[pages.length - 1];
                    // The latest sequence includes events outside the active filters.
                    // Read one matching event ahead, leaving it for the next page.
                    request('/events', 'GET', { after, limit: pageSize + 1, ...filters }, (data) => {
                        if (serial !== generation) {
                            return;
                        }
                        busy = false;
                        if (streamChanged(historyStream, data) || (after && after >= data.latest)) {
                            pages = [0];
                            pageEnd = undefined;
                            events.removeAll();
                            if (after) {
                                refresh();
                                return;
                            }
                        }
                        // An overwritten page boundary cannot lead back to older rows.
                        pages = pages.filter((seq) => seq === 0 || seq >= data.oldest);
                        // Returning to a partly overwritten page must not pull in
                        // entries from the page we just left.
                        if (pageEnd < data.oldest || pageEnd > data.latest) {
                            pageEnd = undefined;
                        }
                        const selected = history.getSelection()[0];
                        const items = data.items.slice(0, pageSize).filter((event) =>
                            pageEnd === undefined || event.seq <= pageEnd);
                        events.loadData(items.map((event) => ({
                            ...event,
                            component: event.components?.map((id) =>
                                componentName(id, result.capabilities[id])).join(' / ') || event.device,
                        })));
                        if (selected) {
                            // Sequence numbers can be reused after a VM restart.
                            const index = events.findBy((row) =>
                                ['seq', 'time', 'device', 'kind', 'index', 'source', 'previous', 'value']
                                    .every((key) => row.get(key) === selected.get(key)));
                            if (index >= 0) {
                                history.getSelectionModel().select(index);
                            }
                        }
                        cursor = items.at(-1)?.seq ?? after;
                        prev.setDisabled(pages.length <= 1);
                        next.setDisabled(data.items.length <= items.length || cursor <= after);
                        range.setText(data.oldest + ' – ' + data.latest + ' · ' + gettext('Lost events') + ' ' + data.lost);
                    }, clear);
                } else {
                    request('/status', 'GET', {}, (states) => {
                        if (serial !== generation) {
                            return;
                        }
                        busy = false;
                        const selected = grid.getSelection()[0]?.getId();
                        const rows = Object.entries(result.capabilities)
                            .filter(([id]) => states[id])
                            .map(([id, cap]) => row(id, cap, states[id]));
                        inputs.loadData(rows);
                        updateListener(rows.map((r) => r.cap));
                        if (inputs.getById(selected)) {
                            grid.getSelectionModel().select(inputs.getById(selected));
                        }
                        grid.down('#restoreAll').setDisabled(!rows.some((r) => r.cap.writable));
                        info.setText(gettext('Temporary inputs survive a reset and expire at power off.'));
                    }, clear);
                }
            }, clear);
        }
        me.items = [grid, history];
        me.callParent();
        const task = { interval: 2000, run: () => {
            if (!busy) {
                refresh();
            }
        } };
        me.on('afterrender', () => Ext.TaskManager.start(task));
        me.on('tabchange', refresh);
        me.on('show', refresh);
        me.on('hide', () => listen.toggle(false));
        // A pending events request or a frozen timer may delay the next poll indefinitely.
        const onVisibilityChange = () => {
            if (document.hidden) {
                listen.toggle(false);
            }
        };
        document.addEventListener('visibilitychange', onVisibilityChange);
        me.on('beforedestroy', () => {
            document.removeEventListener('visibilitychange', onVisibilityChange);
            Ext.TaskManager.stop(task);
            listen.toggle(false);
        });
    },
});
