Ext.define('PVE.qemu.BatteryEdit', {
    extend: 'Proxmox.window.Edit',

    width: 680,
    subject: gettext('Battery'),

    statics: {
        interfaceName: (type) =>
            type === 'sbs'
                ? gettext('Smart Battery System (SBS)')
                : gettext('ACPI Control Method Battery'),
    },

    initComponent: function () {
        const me = this;
        me.isCreate = !me.confid;
        const powerField = (name, label, minValue, maxValue, emptyText) => ({
            xtype: 'proxmoxintegerfield',
            name,
            fieldLabel: label,
            minValue,
            maxValue,
            emptyText,
        });
        const identityField = (name, label, emptyText) => ({
            xtype: 'textfield',
            name,
            fieldLabel: label,
            emptyText,
            maxLength: 31,
            regex: /^[!-+\x2d-~](?:[ -+\x2d-~]*[!-+\x2d-~])?$/,
        });
        const panel = Ext.create('Proxmox.panel.InputPanel', {
            onGetValues: function (values) {
                const options = Object.fromEntries(
                    Object.entries(values).filter(([_key, value]) => value !== ''),
                );
                if (!PVE.Parser.parseBoolean(String(options.disconnected ?? '0'))) {
                    delete options.disconnected;
                } else {
                    options.disconnected = 1;
                }
                return { battery0: PVE.Parser.printPropertyString(options, 'type') };
            },
            column1: [
                {
                    xtype: 'proxmoxKVComboBox',
                    name: 'type',
                    fieldLabel: gettext('Battery interface'),
                    comboItems: [
                        ['acpi', PVE.qemu.BatteryEdit.interfaceName('acpi')],
                        ['sbs', PVE.qemu.BatteryEdit.interfaceName('sbs')],
                    ],
                    allowBlank: false,
                    value: 'acpi',
                },
                identityField('manufacturer', gettext('Manufacturer'), 'QEMU'),
                identityField('model', gettext('Model'), 'Virtual Battery'),
                identityField('serial', gettext('Serial Number'), '1'),
                identityField('chemistry', gettext('Battery chemistry'), 'LION'),
            ],
            column2: [
                powerField('design-capacity', gettext('Design capacity (mWh)'), 1, 2147483647, '50000'),
                powerField('full-capacity', gettext('Full charge capacity (mWh)'), 1, 2147483647),
                powerField('remaining-capacity', gettext('Remaining capacity (mWh)'), 0, 2147483647),
                {
                    xtype: 'proxmoxKVComboBox',
                    name: 'status',
                    fieldLabel: gettext('Battery status'),
                    comboItems: [
                        ['idle', gettext('Idle')],
                        ['discharging', gettext('Discharging')],
                        ['charging', gettext('Charging')],
                    ],
                    value: 'idle',
                },
                powerField('rate', gettext('Charge or discharge rate (mW)'), 0, 2147483647, '0'),
                powerField('voltage', gettext('Battery voltage (mV)'), 1, 65535, '11400'),
            ],
            columnB: [
                {
                    xtype: 'displayfield',
                    itemId: 'sbsHint',
                    userCls: 'pmx-hint',
                    hidden: true,
                    value:
                        gettext(
                            'Smart batteries use a numeric serial number and capacities in multiples of 10 mWh.',
                        ) +
                        '<br>' +
                        gettext(
                            'Some SBS drivers refresh design and full charge capacities only after reconnecting the battery.',
                        ),
                },
                {
                    xtype: 'displayfield',
                    userCls: 'pmx-hint',
                    hidden: me.isCreate,
                    value: gettext(
                        'Battery interface and identity changes take effect after a restart.',
                    ),
                },
                {
                    xtype: 'proxmoxcheckbox',
                    name: 'disconnected',
                    fieldLabel: gettext('Disconnect'),
                },
            ],
        });
        me.items = [panel];
        me.callParent();

        const field = (name) => panel.down(`field[name=${name}]`);
        const design = field('design-capacity');
        const full = field('full-capacity');
        const remaining = field('remaining-capacity');
        const type = field('type');
        const status = field('status');
        const voltage = field('voltage');
        const rate = field('rate');
        const serial = field('serial');
        serial.validator = (value) =>
            type.getValue() !== 'sbs' ||
            !value ||
            (/^[0-9]{1,5}$/.test(value) && Number(value) <= 65535) ||
            gettext('Use up to five digits from 0 to 65535.');
        for (const capacity of [design, full, remaining]) {
            capacity.validator = (value) =>
                type.getValue() !== 'sbs' ||
                Number(value) % 10 === 0 ||
                gettext('Use a multiple of 10 mWh.');
        }
        voltage.validator = (value) =>
            type.getValue() !== 'sbs' ||
            Math.round(((design.getValue() ?? 50000) * 1000) / (Number(value) || 11400)) <= 65534 ||
            gettext('Design capacity at this voltage exceeds 65534 mAh.');
        const updateRate = () => {
            const sbs = type.getValue() === 'sbs';
            const active = sbs && ['charging', 'discharging'].includes(status.getValue());
            const mv = voltage.getValue() || 11400;
            rate.setEmptyText(String(active ? mv : 0));
            rate.setMinValue(active ? Math.ceil(mv / 1000) : 0);
            rate.setMaxValue(sbs ? Math.ceil((32768 * mv) / 1000) - 1 : 2147483647);
            rate.validate();
        };
        for (const item of [type, status, voltage]) {
            me.mon(item, 'change', updateRate);
        }
        updateRate();
        const updateCapacity = () => {
            const max = type.getValue() === 'sbs' ? 655340 : 2147483647;
            design.setMaxValue(max);
            full.setMaxValue(Math.min(design.getValue() ?? 50000, max));
            remaining.setMaxValue(Math.min(full.getValue() ?? design.getValue() ?? 50000, max));
            full.setEmptyText(String(design.getValue() ?? 50000));
            remaining.setEmptyText(String(full.getValue() ?? design.getValue() ?? 50000));
            panel.down('#sbsHint').setVisible(type.getValue() === 'sbs');
            for (const item of [serial, design, full, remaining, voltage]) {
                item.validate();
            }
        };
        for (const item of [type, design, full]) {
            me.mon(item, 'change', updateCapacity);
        }
        updateCapacity();

        if (!me.isCreate) {
            me.load({
                success: ({ result }) => {
                    const config = PVE.Parser.parsePropertyString(result.data.battery0, 'type');
                    panel.setValues({
                        type: 'acpi',
                        status: 'idle',
                        ...config,
                        disconnected: PVE.Parser.parseBoolean(config.disconnected),
                    });
                    updateCapacity();
                },
            });
        }
    },
});
