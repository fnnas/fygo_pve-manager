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
        const radios = Ext.create('Ext.data.Store', {
            fields: ['adapter', 'ssid', 'bssid', 'security', 'channel', 'rssi'],
        });
        const strength = Ext.create('Ext.form.field.Number', {
            value: -50, minValue: -100, maxValue: -1, allowDecimals: false, allowBlank: false,
            width: 98, disabled: true,
        });
        const slider = Ext.create('Ext.slider.Single', {
            minValue: -100, maxValue: -1, value: -50, width: 180, disabled: true,
        });
        const wifiError = (msg) => Ext.Msg.alert(gettext('Error'), msg);
        let radioSeq = 0;
        const reloadRadios = () => {
            const seq = ++radioSeq;
            request('/wireless', 'GET', {}, (data) => {
                if (seq === radioSeq) {
                    radios.loadData(Object.entries(data).flatMap(([adapter, aps]) =>
                        aps.map((ap) => ({ ...ap, adapter }))));
                }
            }, wifiError);
        };
        const updateRadio = (restore) => {
            const entry = wifi.getSelection()[0];
            if (!entry || (!restore && !strength.isValid())) {
                return;
            }
            const { adapter, bssid } = entry.data;
            request('/wireless', 'PUT', restore ? { adapter, restore: 1 } :
                { adapter, bssid, rssi: strength.getValue() }, reloadRadios, wifiError);
        };
        const wifi = Ext.create('Ext.grid.Panel', {
            title: gettext('Wireless Adapter'), store: radios,
            tbar: [
                { text: gettext('Reload'), handler: reloadRadios },
                'RSSI (dBm)', slider, strength,
                { itemId: 'apply', text: gettext('Apply'), disabled: true, handler: () => updateRadio(false) },
                { itemId: 'restore', text: gettext('Restore defaults'), disabled: true, handler: () => updateRadio(true) },
            ],
            columns: [
                { text: gettext('Device'), dataIndex: 'adapter', width: 100, renderer: text },
                { text: 'SSID', dataIndex: 'ssid', flex: 1, renderer: text },
                { text: 'BSSID', dataIndex: 'bssid', width: 165, renderer: text },
                { text: gettext('Channel'), dataIndex: 'channel' },
                { text: gettext('Security'), dataIndex: 'security', renderer: text },
                { text: 'RSSI (dBm)', dataIndex: 'rssi' },
            ],
            listeners: {
                activate: reloadRadios,
                selectionchange: (_model, rows) => {
                    const disabled = !rows.length || !Ext.state.Manager.get('GuiCap').vms['VM.Config.Network'];
                    for (const field of [slider, strength, wifi.down('#apply'), wifi.down('#restore')]) {
                        field.setDisabled(disabled);
                    }
                    if (rows.length) {
                        strength.setValue(rows[0].get('rssi'));
                    }
                },
            },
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
            bt.getStore().loadData(data ? [...data.events].reverse() : []);
            const selected = peripheral.getValue();
            const peers = data?.peripherals || [];
            peripheral.getStore().loadData(peers);
            peripheral.setValue(peers.some((item) => item.id === selected) ? selected : peers[0]?.id ?? null);
            showPeer();
        };
        const reloadBt = () => {
            const seq = ++btSeq;
            request('/bluetooth', 'GET', {}, (data) => {
                if (seq !== btSeq || bt.destroyed) {
                    return;
                }
                devices = data;
                const ids = Object.keys(data).sort();
                const current = btAdapter.getValue();
                btAdapter.setStore(ids);
                btAdapter.setValue(ids.includes(current) ? current : ids[0] ?? null);
                showSensor();
            }, wifiError);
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
        const bt = Ext.create('Ext.grid.Panel', {
            bbar: [
                peripheral, peerStatus, '->',
                { itemId: 'hid', text: gettext('Test input'), disabled: true, handler: () => operatePeer(false) },
                { itemId: 'forget', text: gettext('Forget pairing'), disabled: true, handler: () => operatePeer(true) },
            ],
            title: gettext('Bluetooth'),
            store: { fields: ['seq', 'ms', 'address', 'local', 'name', 'company', 'uuid', 'raw', 'type'] },
            tbar: [
                { text: gettext('Reload'), handler: reloadBt }, btAdapter,
                gettext('Battery') + ' (%)', battery, gettext('Temperature') + ' (°C)', temperature,
                { itemId: 'apply', text: gettext('Apply'), disabled: true, handler: () => setSensor(false) },
                { itemId: 'restore', text: gettext('Restore defaults'), disabled: true, handler: () => setSensor(true) },
            ],
            columns: [
                { text: '#', dataIndex: 'seq', width: 60 },
                { text: 'ms', dataIndex: 'ms' },
                { text: gettext('Local'), dataIndex: 'local', renderer: enabled, width: 70 },
                { text: gettext('Address'), dataIndex: 'address', width: 160, renderer: text },
                { text: gettext('Name'), dataIndex: 'name', renderer: text },
                { text: gettext('Type'), dataIndex: 'type', width: 65 },
                { text: gettext('Company ID'), dataIndex: 'company' },
                { text: 'UUID', dataIndex: 'uuid' },
                { text: gettext('Advertising data'), dataIndex: 'raw', minWidth: 420, flex: 1, renderer: text },
            ],
            listeners: { activate: reloadBt },
        });
        me.mon(btAdapter, 'select', showSensor);
        me.mon(peripheral, 'select', showPeer);
        const controllerFault = (host) => {
            const path = '/thunderbolt/fault';
            const status = Ext.create('Ext.form.field.Display', {
                fieldLabel: gettext('Status'), labelWidth: 100,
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
            request('/thunderbolt', 'GET', {}, (data) => {
                tbBusy = false;
                const selected = tbPorts.getSelection()[0]?.getId();
                tbPorts.down('#monitor').setDisabled(!Object.values(data).some((state) => state.display));
                const links = [];
                const log = [];
                for (const [host, state] of Object.entries(data)) {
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
            if (me.getActiveTab() === wifi || me.getActiveTab() === bt) {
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
        me.on('beforedestroy', () => {
            Ext.TaskManager.stop(task);
            listen.toggle(false);
        });
    },
});
