Ext.define('PVE.qemu.ThunderboltDockNIC', {
    singleton: true,

    canEdit() {
        const caps = Ext.state.Manager.get('GuiCap').vms;
        return !!(caps['VM.Config.HWType'] && caps['VM.Config.Network']);
    },

    // A disconnected parent retains its own settings and the wiring below it.
    attached(config, id) {
        const seen = new Set();
        while (id && config[id] && !seen.has(id)) {
            seen.add(id);
            const dock = PVE.Parser.parsePropertyString(config[id]);
            if (PVE.Parser.parseBoolean(dock.disconnected)) {
                return false;
            }
            if (dock.host) {
                return !!config[dock.host] && (seen.size === 1 ||
                    PVE.qemu.Thunderbolt.supportsDownstream(config, id));
            }
            id = dock.parent;
        }
        return false;
    },

    hardware(view, config, links, add) {
        for (const id of Object.keys(config).filter((key) => /^tbdock[0-3]$/.test(key) && config[key])) {
            const dock = PVE.Parser.parsePropertyString(config[id]);
            const key = id + '-nic';
            const detail = ['Intel 82574L (E1000E)', dock['nic-mac'], dock['nic-bridge'] || gettext('No bridge')];
            if (dock['nic-tag']) {
                detail.push('VLAN ' + dock['nic-tag']);
            }
            if (Number(dock['nic-rate'])) {
                detail.push(dock['nic-rate'] + ' MiB/s');
            }
            if (PVE.Parser.parseBoolean(dock['nic-link-down'])) {
                detail.push(gettext('Network cable disconnected'));
            }
            if (!this.attached(config, id)) {
                detail.push(gettext('Dock not attached'));
            }
            const edit = () => Ext.create('PVE.qemu.ThunderboltEdit', {
                autoShow: true,
                pveSelNode: view.pveSelNode,
                confid: id,
                focusNIC: true,
                url: '/api2/extjs/nodes/' + config.nodename + '/qemu/' + view.pveSelNode.data.vmid + '/config',
                listeners: { destroy: () => view.reload() },
            });
            links.set(key, { parent: id, port: -1 });
            add(key, gettext('Dock network adapter') + ' (' + id + ')',
                detail.filter(Boolean).join(' · '), this.canEdit() ? edit : undefined, 'exchange');
        }
    },

    fields(win) {
        const readOnly = !this.canEdit();
        const bridge = Ext.create('PVE.form.BridgeSelector', {
            name: 'nic-bridge',
            fieldLabel: gettext('Bridge'),
            emptyText: gettext('No bridge'),
            nodename: win.pveSelNode.data.node,
            autoSelect: false,
            allowBlank: true,
            readOnly,
            triggers: {
                clear: {
                    cls: 'x-form-clear-trigger',
                    handler: (field) => field.clearValue(),
                },
            },
            listeners: {
                change: (_field, value) => {
                    for (const name of ['nic-tag', 'nic-rate', 'nic-link-down']) {
                        win.down('field[name=' + name + ']')?.setDisabled(!value);
                    }
                },
            },
        });
        return [
            {
                xtype: 'displayfield',
                fieldLabel: gettext('Dock network adapter'),
                value: 'Intel 82574L (E1000E)',
                submitValue: false,
            },
            bridge,
            {
                xtype: 'pveVlanField',
                name: 'nic-tag',
                allowDecimals: false,
                disabled: true,
                readOnly,
            },
            {
                xtype: 'textfield',
                name: 'nic-mac',
                fieldLabel: gettext('MAC address'),
                vtype: 'MacAddress',
                allowBlank: true,
                emptyText: gettext('Automatic'),
                readOnly,
            },
            {
                xtype: 'numberfield',
                name: 'nic-rate',
                fieldLabel: gettext('Rate limit') + ' (MiB/s)',
                minValue: 0,
                maxValue: 10 * 1024,
                emptyText: gettext('Unlimited'),
                allowBlank: true,
                disabled: true,
                readOnly,
            },
            {
                xtype: 'proxmoxcheckbox',
                name: 'nic-link-down',
                fieldLabel: gettext('Disconnect network cable'),
                disabled: true,
                readOnly,
            },
        ];
    },

    load(win, panel, dock) {
        const bridge = panel.down('field[name=nic-bridge]');
        // A running bridge can be absent from the node's persistent network list.
        // Keep its saved name editable until the user chooses a different bridge.
        bridge.notFoundIsValid = !!dock['nic-bridge'];
        for (const name of ['nic-bridge', 'nic-mac', 'nic-tag', 'nic-rate']) {
            panel.down('field[name=' + name + ']').setValue(dock[name] ?? '');
        }
        panel.down('field[name=nic-link-down]').setValue(PVE.Parser.parseBoolean(dock['nic-link-down']));
        if (win.focusNIC) {
            bridge.focus();
        }
    },

    values(values) {
        const nic = {};
        if (values['nic-mac']) {
            nic['nic-mac'] = values['nic-mac'];
        }
        if (values['nic-bridge']) {
            nic['nic-bridge'] = values['nic-bridge'];
            for (const name of ['nic-tag', 'nic-rate']) {
                if (Number(values[name])) {
                    nic[name] = values[name];
                }
            }
            if (PVE.Parser.parseBoolean(values['nic-link-down'])) {
                nic['nic-link-down'] = 1;
            }
        }
        return nic;
    },
});
