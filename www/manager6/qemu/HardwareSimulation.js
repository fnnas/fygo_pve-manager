Ext.define('PVE.qemu.HardwareSimulation', {
    extend: 'Ext.tab.Panel',
    alias: 'widget.pveHardwareSimulation',

    initComponent: function () {
        const me = this;
        const canEdit = Ext.state.Manager.get('GuiCap').vms['VM.Config.HWType'];
        const text = Ext.String.htmlEncode;
        const info = Ext.create('Ext.toolbar.TextItem');
        const range = Ext.create('Ext.toolbar.TextItem');
        const inputs = Ext.create('Ext.data.Store', {
            fields: ['id', 'device', 'name', 'reading', 'input', 'details', 'cap', 'state'],
            sorters: ['id'],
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
        const componentName = (id, cap = {}) => {
            if (cap.type === 'led') {
                const labels = {
                    status: gettext('Status'), network: gettext('Network'), power: gettext('Power'),
                    blue: gettext('Blue'), red: gettext('Red'), white: gettext('White'),
                };
                const [role, color] = [cap.role, cap.color];
                const label = role?.startsWith('disk-') ? gettext('Disk bay') + ' ' + role.slice(5) : labels[role];
                return  label && labels[color] ? label + ' · ' + labels[color] : id;
            }
            if (cap.type === 'pm1') {
                return gettext('PM1 RTC wake');
            }
            if (cap.type === 'rtc') {
                return gettext('RTC alarm');
            }
            return names[id] || id;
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
                item.reading = enabled(state.enabled);
                item.details = ['day', 'hour', 'minute', 'second'].map((key) => {
                    const v = state[key];
                    return v.wildcard ? '*' : v.valid ? v.value : '?';
                }).join(' / ');
                if (state['pm1-enabled'] !== undefined) {
                    item.details += ' · PM1 ' + enabled(state['pm1-enabled']);
                }
            } else if (cap.type === 'fan') {
                const mode = state.mode === 'auto' ? gettext('Automatic') : gettext('Manual');
                item.details += ' · PWM ' + state.pwm;
                if (state.curve) {
                    item.details += ' (' + mode + ') · ' + state.curve.join(', ');
                }
                if (cap.diskSlots?.length) {
                    item.name += ' · ' + gettext('Disk bay') + ' ' + cap.diskSlots.join(', ');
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
        let cursor = 0;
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
                        failure(res.htmlStatus);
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
                    let after;
                    let offset;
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
                            limit: after === undefined ? 1 : 100,
                        };
                        request('/events', 'GET', params, (page) => {
                            if (audio !== ctx) {
                                return;
                            }
                            if (after === undefined || after > page.latest || page.lost) {
                                volume.gain.cancelScheduledValues(0);
                                volume.gain.value = 0;
                                offset = undefined;
                                after = page.latest;
                            } else {
                                for (const event of page.items) {
                                    const seconds = event.time / 1000;
                                    if (offset === undefined || seconds + offset < ctx.currentTime - 0.5) {
                                        offset = ctx.currentTime + 0.3 - seconds;
                                    }
                                    const at = Math.max(ctx.currentTime, seconds + offset);
                                    const hz = event.value;
                                    const audible = hz >= 20 && hz <= 20000;
                                    if (audible) {
                                        tone.frequency.setValueAtTime(hz, at);
                                    }
                                    volume.gain.setValueAtTime(audible ? 0.06 : 0, at);
                                }
                                after = page.cursor;
                            }
                            Ext.defer(poll, 250);
                        }, (message) => {
                            if (audio === ctx) {
                                fail(message);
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
                { text: gettext('Component'), dataIndex: 'name', width: 225, renderer: text },
                { text: gettext('Device'), dataIndex: 'device', width: 165, renderer: text },
                { text: gettext('Input'), dataIndex: 'input', width: 110, renderer: text },
                { text: gettext('Reading'), dataIndex: 'reading', width: 115, renderer: text },
                { text: gettext('Details'), dataIndex: 'details', flex: 1, renderer: text },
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
                pages.pop();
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
                    refresh();
                },
            }, '-', prev, next],
            bbar: [range],
            columns: [
                { text: '#', dataIndex: 'seq', width: 85 },
                { text: gettext('Virtual time (ms)'), dataIndex: 'time', width: 140 },
                { text: gettext('Component'), dataIndex: 'component', renderer: text, width: 215 },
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
                    clear(result.running ? gettext('No simulated hardware') : gettext('VM is stopped'));
                } else if (me.getActiveTab() === history) {
                    const after = pages[pages.length - 1];
                    request('/events', 'GET', { after, limit: 100, ...filters }, (data) => {
                        if (serial !== generation) {
                            return;
                        }
                        busy = false;
                        if (after > data.latest) {
                            pages = [0];
                            refresh();
                            return;
                        }
                        events.loadData(data.items.map((event) => ({
                            ...event,
                            component: event.components?.map((id) =>
                                componentName(id, result.capabilities[id])).join(' / ') || event.device,
                        })));
                        cursor = data.cursor;
                        prev.setDisabled(pages.length <= 1);
                        next.setDisabled(cursor >= data.latest || cursor <= after);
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
                        listen.setVisible(rows.some((r) => r.device === 'speaker' && r.cap.type === 'beeper'));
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
        me.on('beforedestroy', () => {
            Ext.TaskManager.stop(task);
            listen.toggle(false);
        });
    },
});
