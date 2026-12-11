Ext.define('PVE.qemu.UPSEdit', {
    extend: 'Proxmox.window.Edit',

    width: 680,
    subject: gettext('USB UPS'),

    initComponent: function () {
        const me = this;
        me.isCreate = !me.confid;
        const identity = (name, label, emptyText) => ({
            xtype: 'textfield',
            name,
            fieldLabel: label,
            emptyText,
            maxLength: 63,
            regex: /^[!-+\x2d-~](?:[ -+\x2d-~]*[!-+\x2d-~])?$/,
        });
        const number = (name, label, maxValue, emptyText) => ({
            xtype: 'proxmoxintegerfield',
            name,
            fieldLabel: label,
            minValue: 0,
            maxValue,
            emptyText,
        });
        const check = (name, label, checked = false) => ({
            xtype: 'proxmoxcheckbox',
            name,
            fieldLabel: label,
            checked,
        });
        const panel = Ext.create('Proxmox.panel.InputPanel', {
            onGetValues: function (values) {
                const options = { ...values };
                options.online = PVE.Parser.parseBoolean(String(options.online ?? '0')) ? 1 : 0;
                options.charging =
                    options.online && PVE.Parser.parseBoolean(String(options.charging ?? '0'))
                        ? 1
                        : 0;
                options.disconnected = PVE.Parser.parseBoolean(String(options.disconnected ?? '0'))
                    ? 1
                    : 0;
                return { ups0: PVE.Parser.printPropertyString(options) };
            },
            column1: [
                identity('manufacturer', gettext('Manufacturer'), 'QEMU'),
                identity('model', gettext('Model'), 'Virtual USB UPS'),
                identity('serial', gettext('Serial Number'), '1'),
                check('online', gettext('Utility power available'), true),
                check('charging', gettext('Battery charging')),
            ],
            column2: [
                number('charge', gettext('Remaining battery capacity (%)'), 100, '100'),
                number('load', gettext('Output load (%)'), 100, '20'),
                number('runtime', gettext('Estimated battery runtime (s)'), 65534, '3600'),
                number('low-charge', gettext('Low battery threshold (%)'), 100, '20'),
            ],
            columnB: [
                {
                    xtype: 'displayfield',
                    userCls: 'pmx-hint',
                    value: gettext(
                        'Disconnecting the UPS while on battery power may cause the guest to shut down automatically.',
                    ),
                },
                {
                    xtype: 'displayfield',
                    hidden: me.isCreate,
                    userCls: 'pmx-hint',
                    value: gettext('UPS identity changes take effect after a restart.'),
                },
                check('disconnected', gettext('Disconnect')),
            ],
        });
        me.items = [panel];
        me.callParent();

        const charging = panel.down('field[name=charging]');
        const online = panel.down('field[name=online]');
        me.mon(online, 'change', (_field, value) => {
            if (!value) {
                charging.setValue(false);
            }
            charging.setDisabled(!value);
        });
        if (!me.isCreate) {
            me.load({
                success: ({ result }) => {
                    const data = PVE.Parser.parsePropertyString(result.data.ups0);
                    panel.setValues({
                        ...data,
                        online: PVE.Parser.parseBoolean(data.online, true),
                        charging: PVE.Parser.parseBoolean(data.charging, false),
                        disconnected: PVE.Parser.parseBoolean(data.disconnected, false),
                    });
                },
            });
        }
    },
});
