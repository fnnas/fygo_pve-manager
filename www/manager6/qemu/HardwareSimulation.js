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
        // Only the hardware index is available before the VM has started.
        const readRuntime = (path, success, failure) => {
            request('', 'GET', {}, ({ running }) => {
                if (running) {
                    request(path, 'GET', {}, success, failure);
                } else {
                    failure(gettext('VM is stopped'));
                }
            }, failure);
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
        const canEditWifi = !!Ext.state.Manager.get('GuiCap').vms['VM.Config.Network'];
        const adapter = Ext.create('Ext.form.field.ComboBox', {
            width: 105, editable: false, queryMode: 'local', store: [],
        });
        const radios = Ext.create('Ext.data.Store', {
            fields: ['ssid', 'bssid', 'security', 'channel', 'rssi', 'password', 'hidden', 'connected'],
        });
        const strength = Ext.create('Ext.form.field.Number', {
            value: -50, minValue: -100, maxValue: -1, allowDecimals: false, allowBlank: false,
            width: 98, disabled: true,
        });
        const slider = Ext.create('Ext.slider.Single', {
            minValue: -100, maxValue: -1, value: -50, width: 180, disabled: true,
        });
        const wifiError = (msg) => Ext.Msg.alert(gettext('Error'), msg);
        let air = {};
        let loadingAir = false;
        let radioSeq = 0;
        const showRadio = () => {
            const id = adapter.getValue();
            const aps = air[id] || [];
            const current = aps.find((ap) => ap.connected);
            wifi.down('#association').setText(current
                ? gettext('Connected') + ': ' + text(current.ssid) + ' (' + text(current.bssid) + ')'
                : id ? gettext('Disconnected') : gettext('No data'));
            wifi.down('#add').setDisabled(!canEditWifi || !id || aps.length >= 32);
            wifi.down('#environment').setDisabled(!id);
            wifi.down('#restore').setDisabled(!canEditWifi || !id);
            const selected = wifi.getSelection()[0];
            const value = strength.getValue();
            radios.loadData(aps);
            if (selected) {
                const match = radios.findRecord('bssid', selected.get('bssid'), 0, false, true, true);
                if (match) {
                    wifi.getSelectionModel().select(match);
                    if (value !== selected.get('rssi')) {
                        strength.setValue(value);
                    }
                }
            }
        };
        const reloadRadios = (force = false) => {
            if (loadingAir && !force) {
                return;
            }
            loadingAir = true;
            const seq = ++radioSeq;
            readRuntime('/wireless', (data) => {
                if (seq !== radioSeq) {
                    return;
                }
                loadingAir = false;
                const ids = Object.keys(data).sort();
                const id = adapter.getValue();
                const changed = JSON.stringify(air[id]) !== JSON.stringify(data[id]);
                if (ids.join() !== Object.keys(air).sort().join()) {
                    adapter.setStore(ids);
                    adapter.setValue(ids.includes(id) ? id : ids[0] || null);
                }
                air = data;
                if (force || changed || id !== adapter.getValue()) {
                    showRadio();
                }
            }, (msg) => {
                if (seq === radioSeq) {
                    loadingAir = false;
                    air = {};
                    adapter.setStore([]);
                    adapter.setValue(null);
                    showRadio();
                    wifi.down('#association').setText(msg);
                }
            });
        };
        const updateRadio = (params, dialog) => {
            dialog?.setLoading(true);
            request('/wireless', 'PUT', params, () => {
                dialog?.close();
                reloadRadios(true);
            }, (msg) => {
                dialog?.setLoading(false);
                wifiError(msg);
            });
        };
        const editHotspot = (record) => {
            const id = adapter.getValue();
            if (!canEditWifi || !id) {
                return;
            }
            let n = 1;
            let mac;
            do {
                mac = '02:88:00:00:00:' + (n++).toString(16).padStart(2, '0');
            } while (air[id].some((ap) => ap.bssid.toLowerCase() === mac));
            const api = PVE.qemu.WirelessEdit;
            let chip;
            let mode = record?.get('security') || 'open';
            const ap = record?.data || { bssid: mac, security: 'open', rssi: -50, channel: 6 };
            const password = Ext.create('Ext.form.field.Text', {
                fieldLabel: gettext('Password'), name: 'password', value: ap.password,
                allowBlank: true, disabled: ap.security === 'open', emptyText: 'password12345', maxLength: 63,
                validator: (v) => api.validPassword(v, mode),
            });
            const form = Ext.create('Ext.form.Panel', {
                bodyPadding: 10, border: false, defaults: { anchor: '100%', allowBlank: false },
                items: [
                    { xtype: 'textfield', name: 'ssid', fieldLabel: 'SSID', value: ap.ssid,
                        validator: (v) => new TextEncoder().encode(v).length <= 32 || gettext('Maximum 32 bytes') },
                    { xtype: 'textfield', name: 'bssid', fieldLabel: 'BSSID', value: ap.bssid,
                        validator: (v) => api.validBssid(v, (air[id] || [])
                            .filter((item) => !record || item.bssid !== ap.bssid).map((item) => item.bssid)) },
                    { xtype: 'numberfield', name: 'channel', fieldLabel: gettext('Channel'),
                        minValue: 1, maxValue: 165, allowDecimals: false, value: ap.channel,
                        validator: (v) => api.validChannel(v, chip) },
                    { xtype: 'numberfield', name: 'rssi', fieldLabel: 'RSSI (dBm)',
                        minValue: -100, maxValue: -1, allowDecimals: false, value: ap.rssi },
                    { xtype: 'proxmoxKVComboBox', name: 'security', fieldLabel: gettext('Security'),
                        comboItems: PVE.qemu.WirelessEdit.modes.map((v) => [v, v === 'mixed' ? 'WPA2/WPA3' : v.toUpperCase()]),
                        value: ap.security, listeners: { change: (_field, v) => {
                            mode = v;
                            password.setDisabled(v === 'open');
                            password.validate();
                        } } },
                    password,
                    { xtype: 'checkbox', name: 'hidden', fieldLabel: gettext('Hidden'), checked: !!ap.hidden },
                ],
            });
            const dialog = Ext.create('Ext.window.Window', {
                title: gettext('Simulated hotspots') + ' - ' + id,
                modal: true, width: 430, layout: 'fit', items: [form],
                buttons: [{ text: gettext('Apply'), handler: () => {
                    if (!form.isValid()) {
                        return;
                    }
                    const values = form.getForm().getFieldValues();
                    if (!values.password || values.security === 'open') {
                        delete values.password;
                    }
                    const hotspot = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(values))));
                    updateRadio(record ? { adapter: id, action: 'edit', bssid: ap.bssid, hotspot }
                        : { adapter: id, action: 'add', hotspot }, dialog);
                } }],
            });
            dialog.show();
            dialog.setLoading(true);
            Proxmox.Utils.API2Request({
                url: me.baseUrl.replace(/\/hardware$/u, '/config'), method: 'GET', params: { current: 1 },
                success: ({ result }) => {
                    if (!dialog.destroyed) {
                        chip = PVE.Parser.parsePropertyString(result.data[id] || '').chip;
                        dialog.setLoading(false);
                        form.getForm().findField('channel').validate();
                    }
                },
                failure: (res) => {
                    if (!dialog.destroyed) {
                        dialog.close();
                        wifiError(res.htmlStatus);
                    }
                },
            });
        };
        const editEnvironment = () => {
            const id = adapter.getValue();
            request('/radio', 'GET', { adapter: id }, (data) => {
                if (id !== adapter.getValue()) {
                    return;
                }
                const canWake = Ext.state.Manager.get('GuiCap').vms['VM.PowerMgmt'];
                const wake = Number(data.wow);
                const remote = Number(data['remote-wake']);
                const events = [
                    ['magic', gettext('Magic packet'), wake & 4],
                    ['pattern', gettext('Pattern match'), wake & 2],
                    ['disconnect', gettext('Disconnect'), wake & 128],
                    ['rekey-failure', gettext('GTK rekey failure'), wake & 64],
                    ['network', gettext('Network detected'), remote & 16],
                ].filter((entry) => entry[2] && (remote & wake & 1));
                const flags = Number(data['bt-flags']);
                const activity = [];
                if (flags & 4) {
                    activity.push(gettext('Scanning or advertising'));
                }
                if (flags & 1) {
                    activity.push(gettext('Connected'));
                }
                if (flags & 32) {
                    activity.push('HID');
                }
                if (flags & 64) {
                    activity.push('A2DP');
                }
                const state = activity.length ? activity.join(', ') : flags ? gettext('Idle') : gettext('Disabled');
                const hex = (key, digits) => Number(data[key]).toString(16).padStart(digits, '0');
                const tdma = data.tdma === undefined || !flags ? '' :
                    '<br>TDMA · ' + hex('tdma', 10).match(/../gu).reverse().join(' ') +
                    ' · ' + gettext('Slot') + ' 0x' + hex('tdma-slot', 2) +
                    '<br>PTA A/B · ' + hex('toggle-a', 8) + ' / ' + hex('toggle-b', 8) +
                    '<br>BT TX / LNA · ' + Number(data['bt-power']) + ' / ' + Number(data['bt-lna']);
                const fields = PVE.qemu.WirelessEdit.radioFields().map((field) => ({
                    ...field, value: data[field.name], readOnly: !canEditWifi, allowBlank: false,
                }));
                const form = Ext.create('Ext.form.Panel', {
                    bodyPadding: 12, defaults: { anchor: '100%' },
                    items: [...fields, {
                        xtype: 'displayfield',
                        value: gettext('Channel') + ' ' + Number(data.channel) +
                            ' · Bluetooth ' + state + ' (0x' + flags.toString(16) + ')' +
                            ' · ' + Number(data['effective-rate']) + ' kbit/s<br>' +
                            gettext('Dropped frames') + ' RX/TX ' + Number(data['rx-drops']) +
                            '/' + Number(data['tx-drops']) + tdma +
                            '<br>WoWLAN · ' + gettext('Wake reason') + ' 0x' +
                            Number(data['wake-reason']).toString(16),
                    }, {
                        xtype: 'button', text: gettext('Simulate wake event'), hidden: !events.length,
                        disabled: !canWake, menu: events.map(([event, label]) => ({
                            text: label,
                            handler: () => request('/radio/wake', 'POST', { adapter: id, event },
                                () => dialog.close(), wifiError),
                        })),
                    }, { xtype: 'displayfield', userCls: 'pmx-hint',
                        value: gettext('The limit applies during Bluetooth activity on 2.4 GHz. Zero disables it.') }],
                });
                const apply = (restore) => {
                    if (!restore && !form.getForm().isValid()) {
                        return;
                    }
                    dialog.setLoading(true);
                    const params = restore ? { restore: 1 } : form.getForm().getValues();
                    request('/radio', 'PUT', { ...params, adapter: id }, () => dialog.close(), (msg) => {
                        if (!dialog.destroyed) {
                            dialog.setLoading(false);
                            wifiError(msg);
                        }
                    });
                };
                const dialog = Ext.create('Ext.window.Window', {
                    title: gettext('Radio conditions') + ' · ' + id, modal: true, width: 450,
                    layout: 'fit', items: [form],
                    buttons: [
                        { text: gettext('Restore defaults'), disabled: !canEditWifi, handler: () => apply(true) },
                        { text: gettext('Apply'), disabled: !canEditWifi, handler: () => apply(false) },
                    ],
                });
                dialog.show();
            }, wifiError);
        };
        const wifi = Ext.create('Ext.grid.Panel', {
            title: gettext('Wireless Adapter'), store: radios,
            tbar: [
                adapter, { text: gettext('Reload'), handler: () => reloadRadios(true) },
                { itemId: 'add', text: gettext('Add'), disabled: true, handler: () => editHotspot() },
                { itemId: 'edit', text: gettext('Edit'), disabled: true, handler: () => editHotspot(wifi.getSelection()[0]) },
                { itemId: 'remove', text: gettext('Remove'), disabled: true, handler: () => {
                    const { ssid, bssid } = wifi.getSelection()[0].data;
                    const id = adapter.getValue();
                    Ext.Msg.confirm(gettext('Remove'), text(ssid) + ' (' + text(bssid) + ')?', (answer) => {
                        if (answer === 'yes') {
                            updateRadio({ adapter: id, action: 'remove', bssid });
                        }
                    });
                } },
                { itemId: 'restore', text: gettext('Restore defaults'), disabled: true,
                    handler: () => updateRadio({ adapter: adapter.getValue(), restore: 1 }) },
                { xtype: 'tbtext', itemId: 'association', text: '—' },
            ],
            bbar: [
                { itemId: 'environment', text: gettext('Radio conditions'), disabled: true, handler: editEnvironment },
                'RSSI (dBm)', slider, strength,
                { itemId: 'apply', text: gettext('Apply'), disabled: true, handler: () => {
                    if (strength.isValid()) {
                        updateRadio({ adapter: adapter.getValue(), bssid: wifi.getSelection()[0].get('bssid'),
                            rssi: strength.getValue() });
                    }
                } },
            ],
            columns: [
                { text: 'SSID', dataIndex: 'ssid', flex: 1, minWidth: 140, renderer: text },
                { text: gettext('Status'), dataIndex: 'connected', width: 95,
                    renderer: (v) => v ? gettext('Connected') : '' },
                { text: 'BSSID', dataIndex: 'bssid', width: 165, renderer: text },
                { text: gettext('Channel'), dataIndex: 'channel', width: 80 },
                { text: gettext('Security'), dataIndex: 'security', renderer: text },
                { text: gettext('Password'), dataIndex: 'password', width: 175,
                    renderer: (v, meta, row) => row.get('security') === 'open' ? '—' : text(v || '••••••••') },
                { text: gettext('Hidden'), dataIndex: 'hidden', width: 75, renderer: Proxmox.Utils.format_boolean },
                { text: 'RSSI (dBm)', dataIndex: 'rssi' },
            ],
            listeners: {
                itemdblclick: (_view, row) => editHotspot(row),
                selectionchange: (_model, rows) => {
                    const disabled = !rows.length || !canEditWifi;
                    for (const field of [slider, strength, wifi.down('#apply'), wifi.down('#edit'), wifi.down('#remove')]) {
                        field.setDisabled(disabled);
                    }
                    if (rows.length) {
                        strength.setValue(rows[0].get('rssi'));
                    }
                },
            },
        });
        me.mon(adapter, 'select', () => {
            wifi.getSelectionModel().deselectAll();
            showRadio();
        });
        me.mon(slider, 'change', (_field, value) => strength.setValue(value));
        me.mon(strength, 'change', (field, value) => {
            if (field.isValid()) {
                slider.setValue(value);
            }
        });
        const btAdapter = Ext.create('Ext.form.field.ComboBox', {
            width: 110, editable: false, queryMode: 'local', store: [],
        });
        const battery = Ext.create('Ext.form.field.Number', {
            width: 85, minValue: 0, maxValue: 100, allowDecimals: false, allowBlank: false,
        });
        const temperature = Ext.create('Ext.form.field.Number', {
            width: 100, minValue: -40, maxValue: 125, decimalPrecision: 2, allowBlank: false,
        });
        let devices = {};
        let btSeq = 0;
        const peripheral = Ext.create('Ext.form.field.ComboBox', {
            width: 185, editable: false, queryMode: 'local', valueField: 'id', displayField: 'name',
            store: { fields: ['id', 'name', 'paired', 'connected', 'playing', 'bytes'] },
        });
        const peerStatus = Ext.create('Ext.toolbar.TextItem');
        const showPeer = () => {
            const item = peripheral.getSelection()?.data;
            const disabled = !item || !Ext.state.Manager.get('GuiCap').vms['VM.Config.Network'];
            bt.down('#forget').setDisabled(disabled || !item?.paired);
            bt.down('#hid').setDisabled(disabled || !item?.connected || ![3, 4].includes(item?.id));
            peerStatus.setText(item ? [
                item.paired ? gettext('Paired') : gettext('Unpaired'),
                item.connected ? gettext('Connected') : gettext('Disconnected'),
                item.playing ? gettext('Playing') : '',
                item.bytes === undefined ? '' : item.bytes + ' B',
            ].filter(Boolean).join(' · ') : '');
        };
        const showSensor = () => {
            const data = devices[btAdapter.getValue()];
            const disabled = !data || !Ext.state.Manager.get('GuiCap').vms['VM.Config.Network'];
            for (const field of [battery, temperature, bt.down('#apply'), bt.down('#restore')]) {
                field.setDisabled(disabled);
            }
            battery.setValue(data?.sensor.battery ?? null);
            temperature.setValue(data ? data.sensor.temperature / 100 : null);
            bt.getStore().loadData(data ? PVE.qemu.FnnasBle.rows(data.events) : []);
            const selected = peripheral.getValue();
            const peers = data?.peripherals || [];
            peripheral.getStore().loadData(peers);
            peripheral.setValue(peers.some((item) => item.id === selected) ? selected : peers[0]?.id ?? null);
            showPeer();
        };
        const reloadBt = () => {
            const seq = ++btSeq;
            readRuntime('/bluetooth', (data) => {
                if (seq !== btSeq || bt.destroyed) {
                    return;
                }
                devices = data;
                const ids = Object.keys(data).sort();
                const current = btAdapter.getValue();
                btAdapter.setStore(ids);
                btAdapter.setValue(ids.includes(current) ? current : ids[0] ?? null);
                showSensor();
            }, (msg) => {
                if (seq !== btSeq || bt.destroyed) {
                    return;
                }
                devices = {};
                btAdapter.setStore([]);
                btAdapter.setValue(null);
                showSensor();
                peerStatus.setText(msg);
            });
        };
        const setSensor = (restore) => {
            const adapter = btAdapter.getValue();
            if (!adapter || (!restore && (!battery.isValid() || !temperature.isValid()))) {
                return;
            }
            request('/bluetooth', 'PUT', restore ? { adapter, restore: 1 } : {
                adapter, battery: battery.getValue(), temperature: Math.round(temperature.getValue() * 100),
            }, reloadBt, wifiError);
        };
        const operatePeer = (forget) => {
            const id = peripheral.getValue();
            if (id) {
                const action = forget ? 'forget-' + id : id === 3 ? 'keyboard' : 'mouse';
                request('/bluetooth', 'PUT', { adapter: btAdapter.getValue(), action }, reloadBt, wifiError);
            }
        };
        const expandBle = (open) => {
            for (const item of bt.getView().el.dom.querySelectorAll('details')) {
                item.open = open;
            }
        };
        const bt = Ext.create('Ext.grid.Panel', {
            bufferedRenderer: false,
            bbar: [
                peripheral, peerStatus, '->',
                { itemId: 'hid', text: gettext('Test input'), disabled: true, handler: () => operatePeer(false) },
                { itemId: 'forget', text: gettext('Forget pairing'), disabled: true, handler: () => operatePeer(true) },
            ],
            title: gettext('Bluetooth'),
            store: { fields: ['seq', 'ms', 'address', 'local', 'name', 'company', 'uuid', 'raw', 'type', 'parsed'] },
            tbar: [
                { text: gettext('Reload'), handler: reloadBt }, btAdapter,
                { text: gettext('Expand all'), handler: () => expandBle(true) },
                { text: gettext('Collapse all'), handler: () => expandBle(false) },
                gettext('Battery') + ' (%)', battery, gettext('Temperature') + ' (°C)', temperature,
                { itemId: 'apply', text: gettext('Apply'), disabled: true, handler: () => setSensor(false) },
                { itemId: 'restore', text: gettext('Restore defaults'), disabled: true, handler: () => setSensor(true) },
            ],
            columns: [
                { text: '#', dataIndex: 'seq', width: 44 },
                { text: 'ms', dataIndex: 'ms', width: 76 },
                { text: gettext('Local'), dataIndex: 'local', renderer: enabled, width: 58 },
                { text: gettext('Address'), dataIndex: 'address', width: 148, renderer: text },
                { text: gettext('Type'), dataIndex: 'type', width: 55 },
                { text: gettext('Advertising data'), dataIndex: 'raw', minWidth: 154, flex: 2,
                    cellWrap: true, renderer: PVE.qemu.FnnasBle.raw },
                { text: gettext('Structured decoding'), dataIndex: 'parsed', minWidth: 294, flex: 3,
                    sortable: false, cellWrap: true, renderer: PVE.qemu.FnnasBle.render },
                { text: gettext('Name'), dataIndex: 'name', renderer: text },
                { text: gettext('Company ID'), dataIndex: 'company' },
                { text: 'UUID', dataIndex: 'uuid' },
            ],
            listeners: { activate: reloadBt, afterrender: PVE.qemu.FnnasBle.bind },
        });
        me.mon(btAdapter, 'select', showSensor);
        me.mon(peripheral, 'select', showPeer);
        let tbBusy = false;
        const controllerFault = (host) => {
            const path = '/thunderbolt/fault';
            const status = Ext.create('Ext.form.field.Display', {
                fieldLabel: gettext('Status'), labelWidth: 100, htmlEncode: false,
            });
            const delay = Ext.create('Ext.form.field.Number', {
                fieldLabel: gettext('Delay') + ' (ms)', hidden: !canEdit, value: 500, allowBlank: false,
                allowDecimals: false, minValue: 1, maxValue: 60000, disabled: true,
            });
            const action = Ext.create('Proxmox.form.KVComboBox', {
                fieldLabel: gettext('Action'), hidden: !canEdit, value: 'clear', editable: false,
                comboItems: [
                    ['clear', gettext('Clear reply rule')],
                    ['drop', gettext('Drop next control reply')],
                    ['delay', gettext('Delay next control reply')],
                    ['router', gettext('Reset host router')],
                    ['interface', gettext('Reset host interface')],
                ],
                listeners: { change: (field, value) => delay.setDisabled(value !== 'delay') },
            });
            const win = Ext.create('Ext.window.Window', {
                title: gettext('Controller faults') + ' · ' + host, modal: true,
                width: 520, bodyPadding: 12, layout: 'anchor', defaults: { anchor: '100%' },
                items: [status, action, delay],
                buttons: [
                    { text: gettext('Reload'), handler: () => read() },
                    { text: gettext('Apply'), hidden: !canEdit, handler: () => {
                        const params = { host, action: action.getValue() };
                        if (params.action === 'delay') {
                            if (!delay.isValid()) {
                                return;
                            }
                            params.delay = delay.getValue();
                        }
                        const apply = () => {
                            if (!win.destroyed && canEdit) {
                                win.setLoading(true);
                                request(path, 'PUT', params, read, fail);
                            }
                        };
                        if (params.action === 'clear') {
                            apply();
                        } else {
                            Ext.Msg.confirm(gettext('Warning'),
                                gettext('This affects all ports on the controller. Unmount connected drives first.'),
                                (choice) => { if (choice === 'yes') { apply(); } });
                        }
                    } },
                ],
            });
            const fail = (msg) => {
                if (!win.destroyed) {
                    win.setLoading(false);
                    status.setValue(text(msg));
                }
            };
            function read() {
                if (win.destroyed) {
                    return;
                }
                win.setLoading(true);
                request(path, 'GET', { host }, (d) => {
                    if (!win.destroyed) {
                        win.setLoading(false);
                        status.setValue([
                            text(d.rule || gettext('None')),
                            gettext('Rule matches / triggers') + ' ' + d.matched + ' / ' + d.fired,
                            gettext('Dropped / delayed / pending') + ' ' + [d.dropped, d.delayed, d.pending].join(' / '),
                            gettext('Router / interface resets') + ' ' + d.router + ' / ' + d.interface,
                        ].join('<br>'));
                    }
                }, fail);
            }
            win.mon(me, 'destroy', () => win.destroy());
            win.show();
            read();
        };
        const tbHint = Ext.create('Ext.toolbar.TextItem', { flex: 1, style: 'white-space:normal' });
        const tbEvents = Ext.create('Ext.grid.Panel', {
            region: 'south', height: '40%', split: true,
            title: gettext('Events'),
            store: { fields: ['host', 'port', 'seq', 'ms', 'up'] },
            columns: [
                { text: '#', dataIndex: 'seq', width: 70 },
                { text: 'ms', dataIndex: 'ms', width: 120 },
                { text: gettext('Controller'), dataIndex: 'host', flex: 1 },
                { text: gettext('Port'), dataIndex: 'port', width: 80 },
                { text: gettext('Connected'), dataIndex: 'up', renderer: enabled },
            ],
        });
        const linkMode = Ext.create('Proxmox.form.KVComboBox', {
            comboItems: [
                ['down', gettext('Simulate link failure')], ['up', gettext('Recover link')],
                ...PVE.qemu.Thunderbolt.linkModes, ['restore', gettext('Restore defaults')],
            ],
            value: 'restore', width: 210, disabled: !canEdit,
        });
        const tbPorts = Ext.create('Ext.grid.Panel', {
            region: 'center',
            store: {
                fields: ['id', 'host', 'port', 'speed', 'lanes', 'mode', 'fault', 'pcie',
                    'usb3', 'retimer', 'display_mbps', 'rx_bytes', 'tx_bytes'],
            },
            columns: [
                { text: gettext('Controller'), dataIndex: 'host', flex: 1, minWidth: 130 },
                { text: gettext('Port'), dataIndex: 'port', width: 65 },
                { text: gettext('Link mode'), dataIndex: 'mode', width: 105 },
                { text: gettext('Link speed'), dataIndex: 'speed', width: 160,
                    renderer: (v, meta, rec) => v ? v + ' Gb/s × ' + rec.get('lanes') : '—' },
                { text: 'PCIe', dataIndex: 'pcie', renderer: enabled },
                { text: 'USB3', dataIndex: 'usb3', renderer: enabled },
                { text: 'Retimer', dataIndex: 'retimer', renderer: enabled },
                { text: 'DP (Mb/s)', dataIndex: 'display_mbps', width: 100 },
                { text: 'RX', dataIndex: 'rx_bytes', renderer: Proxmox.Utils.format_size },
                { text: 'TX', dataIndex: 'tx_bytes', renderer: Proxmox.Utils.format_size },
                { text: gettext('Link failure'), dataIndex: 'fault', renderer: enabled },
            ],
            listeners: {
                selectionchange: (sel, rows) => {
                    tbPorts.down('#apply').setDisabled(!canEdit || !rows.length);
                    tbPorts.down('#fault').setDisabled(!rows.length);
                },
            },
            tbar: {
                layout: { overflowHandler: 'scroller' },
                items: [
                    { text: gettext('Reload'), handler: () => loadLinks() },
                    { text: gettext('Controller faults'), itemId: 'fault', disabled: true, handler: () => {
                        const rec = tbPorts.getSelection()[0];
                        if (rec) {
                            controllerFault(rec.get('host'));
                        }
                    } },
                    {
                        text: gettext('VirtIO-GPU secondary monitor'),
                        itemId: 'monitor', disabled: true,
                        hidden: !Ext.state.Manager.get('GuiCap').vms['VM.Console'],
                        handler: () => PVE.qemu.SecondaryMonitor.open(
                            me.baseUrl + '/thunderbolt/display', me.vmid ?? me.baseUrl.split('/').at(-2),
                        ),
                    },
                ],
            },
            bbar: {
                items: [
                    linkMode,
                    { text: gettext('Apply'), itemId: 'apply', disabled: true, handler: () => {
                        const rec = tbPorts.getSelection()[0];
                        if (!rec || tbBusy || !canEdit) {
                            return;
                        }
                        const params = { host: rec.get('host'), port: rec.get('port'), mode: linkMode.getValue() };
                        const apply = () => {
                            tbBusy = true;
                            request('/thunderbolt', 'PUT', params, () => {
                                tbBusy = false;
                                loadLinks();
                            }, (msg) => {
                                tbBusy = false;
                                Ext.Msg.alert(gettext('Error'), msg);
                            });
                        };
                        if (params.mode === 'down') {
                            Ext.Msg.confirm(gettext('Warning'), gettext('Unmount all drives on this link first.'),
                                (choice) => { if (choice === 'yes') { apply(); } });
                        } else {
                            apply();
                        }
                    } },
                    tbHint,
                ],
            },
        });
        const thunderbolt = Ext.create('Ext.panel.Panel', {
            title: gettext('Thunderbolt'), layout: 'border', items: [tbPorts, tbEvents],
        });
        function loadLinks() {
            if (tbBusy || !me.isVisible(true)) {
                return;
            }
            tbBusy = true;
            readRuntime('/thunderbolt', (data) => {
                tbBusy = false;
                const selected = tbPorts.getSelection()[0]?.getId();
                tbPorts.down('#monitor').setDisabled(!Object.values(data).some((state) => state.display));
                const links = [];
                const log = [];
                for (const host of Object.keys(data).sort()) {
                    const state = data[host];
                    for (const row of state.ports) {
                        links.push({ ...row, host, id: host + '-' + row.port });
                    }
                    log.push(...state.events.map((row) => ({ ...row, host })));
                }
                tbPorts.getStore().loadData(links);
                tbEvents.getStore().loadData(log.sort((a, b) => b.ms - a.ms));
                const previous = tbPorts.getStore().getById(selected);
                if (previous) {
                    tbPorts.getSelectionModel().select(previous);
                }
                tbHint.setText(gettext('Disconnect the link before changing its mode.'));
            }, (msg) => {
                tbBusy = false;
                tbPorts.getStore().removeAll();
                tbPorts.down('#monitor').setDisabled(true);
                tbEvents.getStore().removeAll();
                tbHint.setText(msg);
            });
        }
        function refresh() {
            if (me.getActiveTab() === thunderbolt) {
                loadLinks();
                return;
            }
            if (me.getActiveTab() === wifi) {
                if (me.isVisible()) {
                    reloadRadios();
                }
                return;
            }
            if (me.getActiveTab() === bt) {
                return;
            }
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
        me.items = [grid, history, wifi, bt, thunderbolt];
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
