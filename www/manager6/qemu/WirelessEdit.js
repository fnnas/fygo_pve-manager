Ext.define('PVE.qemu.WirelessEdit', {
    extend: 'Proxmox.window.Edit',
    subject: gettext('Wireless Adapter'),
    width: 1040,
    statics: {
        radioFields: () => [
            ['interference', gettext('Interference') + ' (%)'],
            ['rx-loss', gettext('Receive loss') + ' (%)'],
            ['tx-loss', gettext('Transmit loss') + ' (%)'],
            ['coex-rate', gettext('Coexistence limit') + ' (kbit/s)'],
        ].map(([name, fieldLabel]) => ({
            xtype: 'numberfield', name, fieldLabel, labelWidth: 180, allowDecimals: false,
            minValue: 0, maxValue: name === 'coex-rate' ? 1000000 : 100, emptyText: '0',
        })),
        chips: '8822ce 8822be 8821ce 8814ae 8812ae 8821ae 8723de 8822cu 8812cu 8822bu 8812bu 8821cu 8811cu 8723du 8814au 8812au 8821au 8811au 8822cs 8821cs 8822bs 8723ds 8723bs 8723cs'.split(' '),
        modes: ['open', 'wep', 'wpa', 'wpa2', 'wpa3', 'mixed'],
        validChannel: function (value, chip) {
            const c = Number(value);
            const low = c >= 1 && c <= 14;
            const high = ((c >= 36 && c <= 64) || (c >= 100 && c <= 144)) && c % 4 === 0;
            const upper = c >= 149 && c <= 165 && c % 4 === 1;
            return Number.isInteger(c) && (low || (!chip?.startsWith('8723') && (high || upper)))
                || gettext('Invalid channel');
        },
        validPassword: function (v, mode) {
            if (!v || mode === 'open') {
                return true;
            }
            const n = new TextEncoder().encode(v).length;
            return !v.includes('\0') && !/[\r\n]/u.test(v) && (mode === 'wep' ? n === 5 || n === 13 : n >= 8 && n <= 63)
                || gettext('WEP requires 5 or 13 bytes, WPA requires 8 to 63 bytes.');
        },
        validBssid: function (v, existing) {
            return /^[a-f0-9][02468ace](:[a-f0-9]{2}){5}$/iu.test(v)
                && v !== '00:00:00:00:00:00'
                && !existing.some((mac) => mac.toLowerCase() === v.toLowerCase())
                || gettext('Enter a unique, nonzero unicast BSSID.');
        },
        nextHotspot: function (existing) {
            for (let i = 1; i <= existing.length + 1; i++) {
                const bssid = '02:88:00:00:01:' + i.toString(16).padStart(2, '0');
                if (this.validBssid(bssid, existing) === true) {
                    return { ...this.presets('8822ce')[0], bssid, ssid: 'WiFi-' + i };
                }
            }
            throw new Error(gettext('Enter a unique, nonzero unicast BSSID.'));
        },
        presets: function (chip) {
            const channels = [1, 6, 11, 1, 6, 11, 36, 40, 44, 48, 36, 40];
            return channels.slice(0, chip.startsWith('8723') ? 6 : 12).map((channel, i) => {
                const security = this.modes[i % 6];
                return {
                    ssid: 'RTW88-' + (channel <= 14 ? '2G4-' : '5G-') + security.toUpperCase(),
                    bssid: '02:88:00:00:00:' + (i + 1).toString(16).padStart(2, '0'),
                    channel, security, rssi: -30 - i * 5, hidden: false, enabled: true,
                };
            });
        },
    },
    initComponent: function () {
        const me = this;
        const api = PVE.qemu.WirelessEdit;
        me.isCreate = !me.confid;
        const store = Ext.create('Ext.data.Store', {
            fields: ['ssid', 'bssid', 'security', 'channel', 'rssi', 'hidden', 'enabled', 'password'],
            data: api.presets('8822ce'),
        });
        let custom = false;
        const reset = (chip) => {
            store.loadData(api.presets(chip));
            custom = false;
        };
        const chipField = Ext.create('Proxmox.form.KVComboBox', {
            name: 'chip', fieldLabel: gettext('Model'), allowBlank: false,
            comboItems: api.chips.map((chip) => [
                chip, 'RTL' + chip.toUpperCase() + ' (' +
                    (chip.endsWith('e') ? 'PCIe' : chip.endsWith('s') ? 'SDIO' : 'USB') + ')',
            ]),
            value: '8822ce',
        });
        const combo = (chip) => /^(?:8723|8821|8822)/u.test(chip);
        const wakeRx = Ext.create('Proxmox.form.Checkbox', {
            name: 'wake-rx', fieldLabel: gettext('WoWLAN packet reception'), checked: false,
        });
        const bluetooth = Ext.create('Proxmox.form.Checkbox', {
            name: 'bluetooth', fieldLabel: gettext('Bluetooth'), checked: true,
        });
        let editing;
        const edit = Ext.create('Ext.grid.plugin.CellEditing', { clicksToEdit: 1 });
        const number = (minValue, maxValue) => ({
            xtype: 'numberfield', minValue, maxValue, allowBlank: false, allowDecimals: false,
        });
        const grid = Ext.create('Ext.grid.Panel', {
            store, height: 330, plugins: [edit],
            title: gettext('Simulated hotspots'),
            listeners: {
                beforeedit: (_editor, ctx) => {
                    editing = ctx.record;
                    return ctx.field !== 'password' || editing.get('security') !== 'open';
                },
                edit: (_editor, ctx) => {
                    if (ctx.field === 'security' && ctx.value !== ctx.originalValue &&
                        (ctx.value === 'open' || api.validPassword(ctx.record.get('password'), ctx.value) !== true)) {
                        ctx.record.set('password', '');
                    }
                },
            },
            tbar: [
                {
                    text: gettext('Add'), iconCls: 'fa fa-plus',
                    handler: () => {
                        if (store.getCount() >= 32) {
                            return;
                        }
                        const existing = store.getRange().map((r) => r.get('bssid'));
                        custom = true;
                        const [record] = store.add(api.nextHotspot(existing));
                        edit.startEdit(record, 1);
                    },
                },
                {
                    text: gettext('Remove'), iconCls: 'fa fa-trash',
                    handler: () => {
                        store.remove(grid.getSelection());
                        custom = true;
                    },
                },
                { text: gettext('Restore defaults'), handler: () => reset(chipField.getValue()) },
            ],
            columns: [
                { xtype: 'checkcolumn', text: gettext('Enabled'), dataIndex: 'enabled', width: 65 },
                {
                    text: 'SSID', flex: 1, dataIndex: 'ssid', renderer: Ext.htmlEncode,
                    editor: { xtype: 'textfield', allowBlank: false, validator: (v) =>
                        new TextEncoder().encode(v).length <= 32 || gettext('Maximum 32 bytes') },
                },
                {
                    text: 'BSSID', width: 158, dataIndex: 'bssid', renderer: Ext.htmlEncode,
                    editor: { xtype: 'textfield', allowBlank: false, validator: (v) =>
                        api.validBssid(v, store.getRange().filter((r) => r !== editing).map((r) => r.get('bssid'))) },
                },
                {
                    text: gettext('Channel'), width: 86, dataIndex: 'channel',
                    editor: { ...number(1, 165), validator: (v) => api.validChannel(v, chipField.getValue()) },
                },
                { text: gettext('Band'), width: 82, dataIndex: 'channel', renderer: (v) => v <= 14 ? '2.4 GHz' : '5 GHz' },
                {
                    text: gettext('Security'), width: 120, dataIndex: 'security',
                    renderer: (v) => v === 'mixed' ? 'WPA2/WPA3' : Ext.htmlEncode(v.toUpperCase()),
                    editor: { xtype: 'proxmoxKVComboBox', allowBlank: false,
                        comboItems: api.modes.map((v) => [v, v === 'mixed' ? 'WPA2/WPA3' : v.toUpperCase()]) },
                },
                {
                    text: gettext('Password'), width: 112, dataIndex: 'password',
                    renderer: (v, _meta, record) => record.get('security') === 'open' ? '—'
                        : v ? '••••••••' : gettext('Default'),
                    editor: { xtype: 'textfield', inputType: 'password', maxLength: 63,
                        validator: (v) => api.validPassword(v, editing?.get('security')) },
                },
                { text: 'RSSI (dBm)', dataIndex: 'rssi', width: 100, editor: number(-100, -1) },
                { xtype: 'checkcolumn', text: gettext('Hidden'), width: 66, dataIndex: 'hidden' },
            ],
        });
        const panel = Ext.create('Proxmox.panel.InputPanel', {
            onGetValues: function (values) {
                edit.completeEdit();
                const options = { ...values, family: 'rtw88',
                    bluetooth: combo(chipField.getValue()) && bluetooth.getValue() ? 1 : 0 };
                delete options.delete;
                if (wakeRx.getValue()) {
                    options['wake-rx'] = 1;
                } else {
                    delete options['wake-rx'];
                }
                for (const key of ['rate', 'tag', 'macaddr', 'group', 'interference', 'tx-loss', 'rx-loss', 'coex-rate']) {
                    if (!options[key]) {
                        delete options[key];
                    }
                }
                if (custom) {
                    const entries = store.getRange().map(({ data }) => {
                        const { ssid, bssid, channel, security, rssi, hidden, enabled } = data;
                        const ap = { ssid, bssid, channel, security, rssi, hidden, enabled };
                        if (data.password && security !== 'open') {
                            ap.password = data.password;
                        }
                        return ap;
                    });
                    options.air = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(entries))));
                }
                return { [me.confid]: PVE.Parser.printPropertyString(options) };
            },
            column1: [
                { xtype: 'proxmoxKVComboBox', name: 'family', fieldLabel: gettext('Family'),
                    comboItems: [['rtw88', 'rtw88']], value: 'rtw88', allowBlank: false },
                chipField,
                bluetooth,
                wakeRx,
                { xtype: 'textfield', name: 'macaddr', fieldLabel: gettext('MAC address'),
                    emptyText: gettext('auto'), vtype: 'MacAddress' },
            ],
            column2: [
                { xtype: 'PVE.form.BridgeSelector', name: 'bridge', fieldLabel: gettext('Bridge'),
                    nodename: me.pveSelNode.data.node, autoSelect: true, allowBlank: false },
                { xtype: 'pveVlanField', name: 'tag' },
                { xtype: 'textfield', name: 'group', fieldLabel: gettext('Radio group'),
                    regex: /^[A-Za-z0-9_-]{1,32}$/u, emptyText: gettext('Isolated') },
                { xtype: 'numberfield', name: 'rate', minValue: 0, fieldLabel: gettext('Rate limit') + ' (MB/s)',
                    emptyText: gettext('unlimited'), decimalPrecision: 3 },
                ...api.radioFields(),
            ],
            columnB: [grid, { xtype: 'displayfield', userCls: 'pmx-hint',
                value: gettext('RSSI affects signal reporting only. Use the adapter rate limit to control bandwidth.') +
                    '<br>' + gettext('Wireless wake requires ACPI S3 and guest WoWLAN support. Packet reception takes effect after a cold start.') +
                    '<br>' + gettext('Default password for encrypted hotspots is password12345. WEP accepts 5 or 13 bytes and WPA accepts 8 to 63 bytes. Use test credentials only.') }],
        });
        me.items = [panel];
        me.callParent();
        me.mon(store, 'update', () => { custom = true; });
        me.mon(chipField, 'change', (_field, chip) => {
            bluetooth.setDisabled(!combo(chip));
            bluetooth.setValue(combo(chip));
            if (!custom && chip) {
                reset(chip);
            }
        });
        me.load({
            success: ({ result }) => {
                const conf = result.data;
                if (me.isCreate) {
                    me.confid = ['wlan0', 'wlan1', 'wlan2', 'wlan3'].find((id) => !conf[id]);
                    if (!me.confid) {
                        me.close();
                    }
                    return;
                }
                const p = PVE.Parser.parsePropertyString(conf[me.confid]);
                panel.setValues(p);
                wakeRx.setValue(PVE.Parser.parseBoolean(p['wake-rx'], false));
                bluetooth.setDisabled(!combo(p.chip));
                bluetooth.setValue(PVE.Parser.parseBoolean(p.bluetooth, combo(p.chip)));
                if (p.air) {
                    custom = true;
                    const json = new TextDecoder().decode(Uint8Array.from(atob(p.air), (c) => c.charCodeAt(0)));
                    store.loadData(JSON.parse(json).map((ap) => ({ enabled: true, hidden: false, ...ap })));
                } else {
                    reset(p.chip);
                }
            },
        });
    },
});
