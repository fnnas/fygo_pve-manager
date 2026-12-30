Ext.define('PVE.dc.CustomLimits', {
    extend: 'Ext.grid.Panel',
    xtype: 'pveCustomLimits',
    url: '/access/group-policy',

    reload: function () {
        const me = this;
        Proxmox.Utils.API2Request({
            url: me.url,
            method: 'GET',
            waitMsgTarget: me,
            success: ({ result }) => {
                if (me.destroyed) {
                    return;
                }
                me.policy = result.data;
                me.getStore().loadData(
                    Object.entries(me.policy.groups).map(([subject, rule]) => ({
                        subject,
                        ...rule,
                    })),
                );
            },
            failure: (res) => Ext.Msg.alert(gettext('Error'), res.htmlStatus),
        });
    },

    editRule: function (group, record) {
        const me = this;
        if (!me.policy) {
            return;
        }
        const { digest, groups } = me.policy;
        const subject = record?.get('subject');
        const rule = groups[subject] ?? {};
        const title = group ? gettext('Group') : gettext('User');
        const unavailable = (value) => {
            if (!group && value === 'root@pam') {
                return gettext('Exempt from custom limits');
            }
            return groups[(group ? '@' : '') + value]
                ? gettext('Rule exists, edit it in the list')
                : '';
        };
        const choices = (url, key, selected = []) => {
            const store = Ext.create('Ext.data.Store', {
                fields: [key, 'reason'],
                data: selected.map((value) => ({ [key]: value })),
                autoDestroy: true,
            });
            Proxmox.Utils.API2Request({
                url,
                method: 'GET',
                success: ({ result }) => {
                    if (store.destroyed) {
                        return;
                    }
                    const values = result.data.map((entry) => entry[key]);
                    store.loadData(
                        [...new Set([...selected, ...values])].sort().map((value) => ({
                            [key]: value,
                            reason: key === 'id' ? '' : unavailable(value),
                        })),
                    );
                },
                failure: (res) => Ext.Msg.alert(gettext('Error'), res.htmlStatus),
            });
            return {
                store,
                queryMode: 'local',
                displayField: key,
                valueField: key,
                forceSelection: true,
                anyMatch: true,
            };
        };
        const identity = {
            validator: (value) => unavailable(value) || true,
            listeners: {
                beforeselect: (field, entry) => !entry.get('reason'),
            },
            listConfig: {
                emptyText: gettext('No matching entries'),
                getInnerTpl: () =>
                    '<tpl if="reason"><span style="opacity:0.65" aria-disabled="true">' +
                    '{' +
                    (group ? 'groupid' : 'userid') +
                    ':htmlEncode} · {reason:htmlEncode}' +
                    '</span><tpl else>{' +
                    (group ? 'groupid' : 'userid') +
                    ':htmlEncode}</tpl>',
            },
        };
        const devices = ['pci', 'usb'].flatMap((type) => {
            const key = type + '-mappings';
            const selected = rule[key]?.split(',').filter(Boolean) ?? [];
            const enabled = Boolean(Number(rule['allow-' + type]));
            return [
                {
                    xtype: 'checkbox',
                    name: 'allow-' + type,
                    checked: enabled,
                    boxLabel: Ext.String.format(
                        gettext('Allow mapped {0} devices'),
                        type.toUpperCase(),
                    ),
                    listeners: {
                        change: (box, value) =>
                            box
                                .up('form')
                                .down('[name=' + key + ']')
                                .setDisabled(!value),
                    },
                },
                {
                    xtype: 'tagfield',
                    name: key,
                    value: selected,
                    fieldLabel: type.toUpperCase(),
                    ...choices('/cluster/mapping/' + type, 'id', selected),
                    disabled: !enabled,
                    allowBlank: false,
                },
            ];
        });
        const number = (key, label, min = 1, unit = 1) => ({
            xtype: 'numberfield',
            name: key,
            fieldLabel: label,
            minValue: min,
            minText: Ext.String.format(
                gettext('Enter a value of at least {0}.'),
                key === 'max-disk-bytes' ? '1 B' : min + (key === 'max-memory' ? ' MiB' : ''),
            ),
            negativeText: gettext('The value cannot be negative'),
            // Ext rounds pasted fractions on blur when allowDecimals is false.
            // Keep the input for validation. A single byte in GiB needs 30 places.
            decimalPrecision: 30,
            validator: (value) =>
                unit !== 1 ||
                !value ||
                Number.isSafeInteger(Number(value)) ||
                gettext('Enter an integer.'),
            emptyText: gettext('Unlimited'),
            value: rule[key] ? Number(rule[key]) / unit : null,
        });
        const win = Ext.create('Ext.window.Window', {
            title: gettext('Custom Limits') + ' · ' + title,
            modal: true,
            width: 570,
            layout: 'fit',
            items: [
                {
                    xtype: 'form',
                    items: [
                        {
                            xtype: 'tabpanel',
                            deferredRender: false,
                            defaults: {
                                bodyPadding: 12,
                                layout: 'anchor',
                                defaults: { anchor: '100%', labelWidth: 184 },
                            },
                            items: [
                                {
                                    title: gettext('General'),
                                    items: [
                                        subject
                                            ? {
                                                  xtype: 'displayfield',
                                                  fieldLabel: title,
                                                  value: Ext.String.htmlEncode(subject),
                                              }
                                            : {
                                                  xtype: 'combobox',
                                                  fieldLabel: title,
                                                  name: 'identity',
                                                  ...identity,
                                                  allowBlank: false,
                                                  ...choices(
                                                      group ? '/access/groups' : '/access/users',
                                                      group ? 'groupid' : 'userid',
                                                  ),
                                              },
                                        {
                                            xtype: 'checkbox',
                                            name: 'enabled',
                                            fieldLabel: gettext('Enabled'),
                                            checked: !subject || Boolean(Number(rule.enabled)),
                                        },
                                        {
                                            xtype: 'textfield',
                                            name: 'vmid-range',
                                            fieldLabel: gettext('VMID ranges'),
                                            value: rule['vmid-range'],
                                            emptyText: '100-199,300,400-499',
                                            maxLength: 2048,
                                            allowBlank: false,
                                            validator: (value) =>
                                                value.split(',').every((part) => {
                                                    const match = part
                                                        .trim()
                                                        .match(
                                                            /^([1-9]\d{2,8})(?:\s*-\s*([1-9]\d{2,8}))?$/,
                                                        );
                                                    return (
                                                        match &&
                                                        (!match[2] ||
                                                            Number(match[1]) <= Number(match[2]))
                                                    );
                                                }) || gettext('Invalid VMID range'),
                                        },
                                        {
                                            xtype: 'textfield',
                                            name: 'comment',
                                            fieldLabel: gettext('Comment'),
                                            value: rule.comment,
                                            maxLength: 512,
                                        },
                                        {
                                            xtype: 'component',
                                            html: gettext(
                                                'Restrictions never grant access. Explicit VM permissions outside the ranges remain unchanged.',
                                            ),
                                        },
                                    ],
                                },
                                {
                                    title: gettext('Resources'),
                                    items: [
                                        number('max-memory', gettext('Memory') + ' (MiB)', 16),
                                        number('max-vcpus', gettext('Total threads')),
                                        number(
                                            'max-disk-bytes',
                                            gettext('Total disk size') + ' (GiB)',
                                            1 / 2 ** 30,
                                            2 ** 30,
                                        ),
                                        {
                                            xtype: 'component',
                                            html: gettext(
                                                'Per VM. Unused disks count towards the total. Overlapping limits use the lowest value.',
                                            ),
                                        },
                                    ],
                                },
                                {
                                    title: gettext('Passthrough'),
                                    items: [
                                        ...devices,
                                        {
                                            xtype: 'component',
                                            html: gettext(
                                                'Only listed mappings with Mapping.Use are allowed.',
                                            ),
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
            buttons: [
                { text: gettext('Cancel'), handler: () => win.close() },
                {
                    text: gettext('OK'),
                    handler: () => {
                        const panel = win.down('form');
                        const form = panel.getForm();
                        if (!form.isValid()) {
                            panel.down('tabpanel').setActiveTab(
                                form
                                    .getFields()
                                    .findBy((f) => !f.isValid())
                                    .up('panel'),
                            );
                            return;
                        }
                        const field = (name) => form.findField(name).getValue();
                        const params = {
                            digest,
                            subject: subject || (group ? '@' : '') + field('identity'),
                            enabled: Number(field('enabled')),
                            'vmid-range': field('vmid-range'),
                            comment: field('comment'),
                        };
                        for (const key of ['max-memory', 'max-vcpus', 'max-disk-bytes']) {
                            // Preserve exact API integers on edits to other tabs. Large byte
                            // limits may lose low bits when converted to a JS number in GiB.
                            if (rule[key] !== undefined && !form.findField(key).isDirty()) {
                                params[key] = rule[key];
                            } else if (field(key) !== null) {
                                params[key] =
                                    key === 'max-disk-bytes'
                                        ? Math.round(field(key) * 2 ** 30)
                                        : field(key);
                            }
                        }
                        for (const type of ['pci', 'usb']) {
                            params['allow-' + type] = Number(field('allow-' + type));
                            params[type + '-mappings'] = field(type + '-mappings').join(',');
                        }
                        Proxmox.Utils.API2Request({
                            url: me.url,
                            method: 'PUT',
                            params,
                            waitMsgTarget: win,
                            success: () => {
                                win.close();
                                me.reload();
                            },
                            failure: (res) =>
                                Ext.Msg.alert(
                                    gettext('Error'),
                                    PVE.qemu.CustomLimitErrors.ruleError(res),
                                ),
                        });
                    },
                },
            ],
        });
        win.show();
    },

    initComponent: function () {
        const me = this;
        const edit = () => {
            const rec = me.getSelection()[0];
            if (rec) {
                me.editRule(rec.get('subject').startsWith('@'), rec);
            }
        };
        const remove = () => {
            const subject = me.getSelection()[0].get('subject');
            const digest = me.policy.digest;
            Ext.Msg.confirm(gettext('Remove'), Ext.String.htmlEncode(subject), (btn) => {
                if (btn === 'yes') {
                    Proxmox.Utils.API2Request({
                        // pveproxy rejects DELETE bodies. Keep the concurrency check in the URL.
                        url: me.url + '?' + Ext.Object.toQueryString({ digest, subject }),
                        method: 'DELETE',
                        waitMsgTarget: me,
                        success: () => me.reload(),
                        failure: (res) => Ext.Msg.alert(gettext('Error'), res.htmlStatus),
                    });
                }
            });
        };
        const limit = (value) => value || '—';
        const mapping = (value, meta, rec) =>
            Number(rec.get('allow-' + meta.column.dataIndex.split('-')[0]))
                ? Ext.String.htmlEncode(value)
                : '—';
        Ext.apply(me, {
            store: {
                fields: [
                    'subject',
                    'enabled',
                    'blocked',
                    'vmid-range',
                    'max-memory',
                    'max-vcpus',
                    'max-disk-bytes',
                    'allow-pci',
                    'allow-usb',
                    'pci-mappings',
                    'usb-mappings',
                    'comment',
                ],
                sorters: ['subject'],
            },
            tbar: [
                {
                    text: gettext('Add'),
                    menu: [
                        { text: gettext('User'), handler: () => me.editRule(false) },
                        { text: gettext('Group'), handler: () => me.editRule(true) },
                    ],
                },
                { xtype: 'proxmoxButton', text: gettext('Edit'), disabled: true, handler: edit },
                {
                    xtype: 'proxmoxButton',
                    text: gettext('Remove'),
                    disabled: true,
                    handler: remove,
                },
                '->',
                { iconCls: 'fa fa-refresh', handler: () => me.reload() },
            ],
            columns: [
                {
                    text: gettext('User/Group'),
                    dataIndex: 'subject',
                    width: 155,
                    renderer: Ext.String.htmlEncode,
                },
                {
                    text: gettext('Status'),
                    dataIndex: 'enabled',
                    width: 100,
                    renderer: (v, m, r) =>
                        r.get('blocked')
                            ? gettext('Unavailable')
                            : Proxmox.Utils.format_boolean(Number(v)),
                },
                {
                    text: gettext('VMID ranges'),
                    dataIndex: 'vmid-range',
                    flex: 2,
                    minWidth: 135,
                    renderer: Ext.String.htmlEncode,
                },
                { text: gettext('Memory') + ' (MiB)', dataIndex: 'max-memory', renderer: limit },
                { text: gettext('Total threads'), dataIndex: 'max-vcpus', renderer: limit },
                {
                    text: gettext('Total disk size'),
                    dataIndex: 'max-disk-bytes',
                    renderer: (v) => (v ? Proxmox.Utils.format_size(Number(v)) : '—'),
                },
                { text: 'PCI', dataIndex: 'pci-mappings', renderer: mapping },
                { text: 'USB', dataIndex: 'usb-mappings', renderer: mapping },
                {
                    text: gettext('Comment'),
                    dataIndex: 'comment',
                    flex: 1,
                    minWidth: 95,
                    renderer: Ext.String.htmlEncode,
                },
            ],
            listeners: { itemdblclick: edit },
        });
        me.callParent();
        me.reload();
    },
});
