Ext.define('PVE.qemu.BoardEdit', {
    singleton: true,

    types: {
        asmedia1062: 'SATA · ASM1062',
        'pcie-ahci': 'SATA · PCIe AHCI',
        'qemu-xhci': 'USB xHCI',
        it5570: 'Super I/O · IT5570',
        'it8613e-superio': 'Super I/O · IT8613E',
        gpio: 'GPIO',
        rtc: 'RTC',
        pm1: 'PM1',
        'root-port': 'PCIe Root Port',
        fnoscheck: 'USB · fnoscheck.sh',
    },

    menu(view) {
        return {
            text: gettext('Board devices'),
            iconCls: 'fa fa-fw fa-microchip',
            disabled: !Ext.state.Manager.get('GuiCap').vms['VM.Config.HWType'],
            menu: Object.entries(this.types).map(([type, text]) => ({
                text,
                handler: () => this.open(view, { type }),
            })),
        };
    },

    attach(view, boardPort, boardBus = 'sata') {
        const caps = Ext.state.Manager.get('GuiCap').vms;
        const items = [];
        const add = (text, editor, extra = {}) => items.push({
            text,
            handler: view.boardEditor(editor, { boardPort, boardBus, ...extra }),
        });
        if (caps['VM.Config.Disk']) {
            add(gettext('Hard Disk'), 'HDEdit');
            add(gettext('Import Hard Disk'), 'HDEdit', { importDisk: true });
            for (const confid of Object.keys(view.boardConfig).filter((k) => /^unused\d+$/.test(k))) {
                add(confid, 'HDEdit', { confid });
            }
        }
        if (boardBus === 'sata' && caps['VM.Config.CDROM']) {
            add(gettext('CD/DVD Drive'), 'CDEdit');
        }
        if (items.length) {
            Ext.create('Ext.menu.Menu', {
                items,
                listeners: { hide: (menu) => Ext.defer(() => menu.destroy(), 1) },
            }).showBy(view.down('button') ?? view);
        }
    },

    open(view, device) {
        const { node, vmid } = view.pveSelNode.data;
        const url = '/nodes/' + node + '/qemu/' + vmid + '/config';
        Proxmox.Utils.API2Request({
            url,
            method: 'GET',
            waitMsgTarget: view,
            failure: (res) => Ext.Msg.alert(gettext('Error'), res.htmlStatus),
            success: (res) => {
                const config = { ...res.result.data, nodename: node };
                const open = (script) => {
                    if (!view.destroyed) {
                        this.edit(view, device, url, config, script);
                    }
                };
                if (device.type !== 'fnoscheck' || !Ext.state.Manager.get('GuiCap').vms['VM.Config.HWType']) {
                    open();
                    return;
                }
                Proxmox.Utils.API2Request({
                    url: url.replace(/config$/, 'fnoscheck-default'),
                    method: 'GET',
                    waitMsgTarget: view,
                    failure: (response) => Ext.Msg.alert(gettext('Error'), response.htmlStatus),
                    success: (response) => open(response.result.data),
                });
            },
        });
    },

    edit(view, device, url, config, defaultScript = '') {
        const board = PVE.qemu.Board;
        const devices = board.devices(config);
        const extra = board.extras(config);
        const { type } = device;
        const adding = !device.id;
        const d = adding ? { type } : devices.find((x) => x.id === device.id && x.type === type);
        if (!d) {
            view.reload();
            return;
        }
        if (adding) {
            let i = 0;
            while (devices.some((x) => x.id === 'fygo' + i)) {
                i++;
            }
            d.id = 'fygo' + i;
        }
        const fields = [];
        const choose = (name, label, pairs) => fields.push({
            xtype: 'proxmoxKVComboBox', name, fieldLabel: label, comboItems: pairs,
            value: d[name] ?? pairs[0]?.[0], allowBlank: false,
        });
        const num = (name, value, minValue, maxValue, hint) => fields.push({
            xtype: 'numberfield', name, fieldLabel: name, minValue, maxValue,
            allowDecimals: false, value, allowBlank: value === undefined,
            validator: name.endsWith('-rpm') ? (ec ? board.validateECFanSpeed : board.validateFanSpeed) : undefined,
            emptyText: hint === undefined ? '' : String(hint),
        });
        const info = (text) => fields.push({
            xtype: 'displayfield', value: Ext.htmlEncode(text), submitValue: false,
        });
        info(d.id + (d.fixed ? ' · ' + gettext('Onboard') : ''));
        const script = type === 'fnoscheck';
        const sio = type === 'it8613e-superio';
        const ec = type === 'it5570';
        const canEdit = Ext.state.Manager.get('GuiCap').vms['VM.Config.HWType'];
        const property = script ? 'fnoscheck' : sio || ec ? 'superio' : undefined;
        if (!adding) {
            for (const [key, value] of Object.entries(d)) {
                if (!['id', 'type', 'fixed', 'options'].includes(key)) {
                    const display = key === 'addr' && typeof value === 'number'
                        ? '0x' + value.toString(16) : typeof value === 'object' ? JSON.stringify(value) : String(value);
                    info(key + ' · ' + display);
                }
            }
        }
        if (adding && ['asmedia1062', 'pcie-ahci', 'qemu-xhci'].includes(type)) {
            const slots = board.profile(config)?.expansionSlots ?? ['1e.0', '1f.0'];
            const free = type === 'pcie-ahci' ? [] : slots.filter((addr) => !devices.some((x) => x.addr === addr));
            const roots = devices.filter((root) => root.type === 'root-port' &&
                root.slot === root.id && !devices.some((child) => child.bus === root.id));
            choose('addr', 'PCI', [
                ...roots.map((root) => [root.id, root.id + ' · ' + root.addr]),
                ...free.map((addr) => [addr, 'pci.4 · ' + addr]),
            ]);
            if (type === 'pcie-ahci') {
                const count = board.freeSataPorts(config, 30).length;
                if (!roots.length || !count) {
                    Ext.Msg.alert(gettext('Error'), gettext('An unused PCIe root port and free SATA slots are required.'));
                    return;
                }
                num('ports', Math.min(4, count), 1, count);
                fields[fields.length - 1].fieldLabel = gettext('Port count');
            }
            if (type === 'asmedia1062') {
                d.ports = board.freeSataPorts(config, 2);
                if (d.ports.length < 2) {
                    Ext.Msg.alert(gettext('Error'), gettext('Two free SATA ports are required.'));
                    return;
                }
                info('SATA ' + d.ports.join(', '));
            }
        } else if (adding && type === 'gpio') {
            num('addr', 0xfd000000, 0xfd000000, 0xfdffffff);
            choose('size', gettext('Size'), [1, 2, 4].map((n) => [n, n + ' B']));
            for (const key of ['mask', 'write', 'default']) {
                num(key, key === 'mask' ? 1 : 0, 0, 0xffffffff);
            }
        } else if (adding && type === 'root-port') {
            choose('model', gettext('Model'), ['pcie-root-port',
                ...['1c0', '1c1', '1c2', '1c3', '1c6', '1d0', '1d1', '1d2', '1d3'].map(
                    (suffix) => 'adl-n-pcie-root-port-' + suffix,
                ),
            ].map((name) => [name, name]));
            const slots = board.profile(config)?.pcieSlots ?? Array.from({ length: 16 }, (_, i) => i + 4);
            const ports = slots
                .filter((n) => {
                    const pci = config['hostpci' + (n - 4)];
                    return !pci || PVE.Parser.parsePropertyString(pci, 'host')['tb-dock'];
                })
                .map((n) => n.toString(16) + '.0');
            choose('addr', 'PCIe', ports.filter((a) => !devices.some((x) => x.addr === a)).map((a) => [a, a]));
            d.slot = d.id;
        } else if (adding && type === 'pm1') {
            num('addr', 6144, 4096, 65532);
        }
        const liveGPIO = !adding && type === 'gpio' && canEdit && d.mask !== 0;
        if (liveGPIO) {
            num('value', d.default ?? 0, 0, 2 ** (8 * d.size) - 1);
            num('duration', undefined, 1, 4294967295);
            info(gettext('Duration in seconds. Leave empty to hold the input level.'));
        }
        if (script) {
            if (adding) {
                choose('bus', 'USB xHCI', devices.filter((x) => x.type === 'qemu-xhci').map((x) => [x.id, x.id]));
                num('port', 1, 1, 4);
                info(gettext('Requires an available USB xHCI port.'));
            }
            info(gettext('Clear the field to restore the default script. Changes apply on the next start.'));
            fields.push({
                xtype: 'textareafield', name: 'script', height: 260,
                fieldLabel: 'fnoscheck.sh', fieldStyle: 'font-family:monospace',
                value: config.fnoscheck ? board.decode(config.fnoscheck) : defaultScript,
                validator: (value) => new TextEncoder().encode(value).length <= 30720 || '30 KiB',
            });
        }
        if (type === 'it5570' && adding) {
            choose('sio', 'Super I/O', [[46, '0x2e'], [78, '0x4e']]);
            choose('mailbox', 'EC', [[0, 'ACPI · 0x62/66'], [1, 'BRAM · 0x360/361 + 0x68/6c']]);
        }
        if (ec) {
            const current = config.superio ? JSON.parse(board.decode(config.superio)) : {};
            for (let i = 1; i <= 3; i++) {
                const key = 'fan' + i + '-rpm';
                num(key, current[key], 0, 65535, d.options?.[key] ?? 1200);
            }
            for (let i = 0; i <= 7; i++) {
                const key = 'vin' + i + '-mv';
                num(key, current[key], 0, 3000, d.options?.[key] ?? 1500);
            }
        }
        if (sio) {
            info(gettext('Fan mode: 0 fixed, 1 PWM. Lock: 0 off, 1 on. Temperatures in m°C, voltages in mV.'));
            if (adding) {
                choose('sio', 'Super I/O', [[46, '0x2e'], [78, '0x4e']]);
                choose('hwm', 'HWM', [656, 2608, 2624, 2640].map((n) => [n, '0x' + n.toString(16)]));
            }
            const current = config.superio ? JSON.parse(board.decode(config.superio)) : {};
            const sensor = (key, min, max) => num(key, current[key], min, max, d.options?.[key]);
            if (d.options?.['fan1-rpm'] !== undefined) {
                sensor('fan1-rpm', 0, 61363);
            }
            for (let i = 2; i <= 5; i++) {
                for (const key of ['rpm', 'max-rpm', 'mode', 'lock']) {
                    sensor('fan' + i + '-' + key, 0, key.endsWith('rpm') ? 61363 : 1);
                }
            }
            for (let i = 1; i <= 3; i++) {
                const binding = Object.values(board.profile(config)?.bindings ?? {}).find(
                    (entry) => entry.type === 'temperature' && entry.channel === i,
                );
                sensor('temp' + i + '-mc', binding?.min ?? -128000, binding?.max ?? 127000);
            }
            for (let i = 0; i <= 12; i++) {
                const key = 'in' + i + '-mv';
                if (!board.profile(config)?.reservedInputs?.includes(key)) {
                    sensor(key, 0, 2805);
                }
            }
            sensor('pme-f4-default', 0, 255);
        }
        const form = Ext.create('Ext.form.Panel', {
            bodyPadding: 12, scrollable: true, defaults: { anchor: '100%', labelWidth: 150 },
            items: fields,
        });
        const save = (remove) => {
            if (!remove && !form.isValid()) {
                return;
            }
            if (liveGPIO && !remove) {
                const { value, duration } = form.getForm().getFieldValues();
                const gpio = { id: d.id, value };
                if (!Ext.isEmpty(duration)) {
                    gpio.duration = duration;
                }
                Proxmox.Utils.API2Request({
                    url: url.replace(/config$/, 'gpio'), method: 'POST', params: gpio,
                    waitMsgTarget: win,
                    failure: (res) => Ext.Msg.alert(gettext('Error'), res.htmlStatus),
                    success: () => win.close(),
                });
                return;
            }
            const params = { digest: config.digest };
            const clear = [];
            const set = (key, value) => {
                if (value) {
                    params[key] = board.encode(value);
                } else if (config[key]) {
                    clear.push(key);
                }
            };
            const values = {};
            for (const field of form.getForm().getFields().items) {
                if (field.submitValue) {
                    values[field.getName()] = field.getValue();
                }
            }
            if (adding || remove) {
                const list = extra.filter((x) => x.id !== d.id);
                if (!remove) {
                    const props = sio ? { sio: values.sio, hwm: values.hwm }
                        : ec ? { sio: values.sio, mailbox: values.mailbox }
                        : script ? { bus: values.bus, port: values.port } : values;
                    if (type === 'pcie-ahci') {
                        props.ports = board.freeSataPorts(config, values.ports);
                    }
                    if (typeof props.addr === 'string' && props.addr.startsWith('fygo')) {
                        props.bus = props.addr;
                        delete props.addr;
                    }
                    list.push({ ...d, ...props });
                }
                set('components', list.length ? JSON.stringify(list) : '');
            }
            if (property) {
                delete values.sio;
                delete values.hwm;
                delete values.mailbox;
                const overrides = Object.entries(values).filter(([, v]) => !Ext.isEmpty(v));
                const content = script ? values.script.replace(/\r\n?/g, '\n')
                    : overrides.length ? JSON.stringify(Object.fromEntries(overrides)) : '';
                set(property, remove || (script && content === defaultScript) ? '' : content);
            }
            if (clear.length) {
                params.delete = clear.join(',');
            }
            Proxmox.Utils.API2Request({
                url, method: 'PUT', params, waitMsgTarget: win,
                failure: (res) => Ext.Msg.alert(gettext('Error'), res.htmlStatus),
                success: () => {
                    win.close();
                    view.reload();
                },
            });
        };
        const win = Ext.create('Ext.window.Window', {
            title: this.types[type] ?? type, width: 540, maxHeight: Ext.getBody().getViewSize().height * 0.8,
            modal: true, layout: 'fit', items: [form],
            buttons: [
                { text: gettext('Remove'), hidden: !canEdit || adding || d.fixed, handler: () => save(true) },
                { text: gettext('OK'), hidden: !canEdit || (!adding && !property && !liveGPIO), handler: () => save(false) },
                { text: gettext('Close'), handler: () => win.close() },
            ],
        });
        win.show();
    },
});
