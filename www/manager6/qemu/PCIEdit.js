Ext.define('PVE.qemu.PCIInputPanel', {
    extend: 'Proxmox.panel.InputPanel',

    onlineHelp: 'qm_pci_passthrough_vm_config',

    controller: {
        xclass: 'Ext.app.ViewController',

        setVMConfig: function (vmconfig) {
            let me = this;
            let view = me.getView();
            let vm = me.getViewModel();
            me.vmconfig = vmconfig;

            let hostpci = me.vmconfig[view.confid] || '';

            let values = PVE.Parser.parsePropertyString(hostpci, 'host');
            if (values.host) {
                if (!values.host.match(/^[0-9a-f]{4}:/i)) {
                    // add optional domain
                    values.host = '0000:' + values.host;
                }
                if (values.host.length < 11) {
                    // 0000:00:00 format not 0000:00:00.0
                    values.host += '.0';
                    values.multifunction = true;
                }
                values.type = 'raw';
            } else if (values.mapping) {
                values.type = 'mapped';
            }
            me.configuredMDev = values.mdev
                ? {
                      selector: values.type === 'raw' ? 'selector' : 'mapped_selector',
                      value: values.host || values.mapping,
                  }
                : undefined;
            vm.set('isMapped', values.type !== 'raw');

            values['x-vga'] = PVE.Parser.parseBoolean(values['x-vga'], 0);
            values.pcie = PVE.Parser.parseBoolean(values.pcie, 0);
            values.rombar = PVE.Parser.parseBoolean(values.rombar, 1);
            values.display = PVE.Parser.parseBoolean(values.display, 0);
            values.ramfb = PVE.Parser.parseBoolean(values.ramfb, 0);

            const position = me.lookup('position');
            const occupied = new Set();
            const choices = [['board', gettext('Motherboard')]];
            for (const [id, spec] of Object.entries(vmconfig)) {
                if (/^hostpci\d+$/.test(id) && id !== view.confid && spec) {
                    const card = PVE.Parser.parsePropertyString(spec, 'host');
                    occupied.add(card['tb-dock'] + ':' + card['tb-slot']);
                }
            }
            for (const id of Object.keys(vmconfig).sort()) {
                if (!/^tbdock[0-3]$/.test(id) || !vmconfig[id]) {
                    continue;
                }
                for (const slot of [1, 2]) {
                    const key = id + ':' + slot;
                    if (!occupied.has(key)) {
                        choices.push([key, id + ' · ' + gettext('Internal PCIe slot') + ' ' + slot]);
                    }
                }
            }
            const current = values['tb-dock'];
            const available =
                PVE.qemu.Architecture.isQ35Machine(vmconfig.machine, view.nodename) &&
                !/(^|,)viommu=/.test(vmconfig.machine) &&
                !PVE.Parser.parseBoolean(values['legacy-igd'], false) &&
                choices.length > 1;
            position.store.loadData(choices);
            position.setVisible(!!current || available);
            values.position = current ? current + ':' + values['tb-slot'] : 'board';
            view.setValues(values);
            me.updatePosition(position, values.position);
            if (!PVE.qemu.Architecture.isQ35Machine(me.vmconfig.machine, view.nodename)) {
                // machine is not set to some variant of q35, so we disable pcie
                let pcie = me.lookup('pcie');
                pcie.setDisabled(true);
                pcie.setBoxLabel(gettext('Q35 only'));
            }

            if (values.romfile) {
                me.lookup('romfile').setVisible(true);
            }
        },

        updatePosition: function (field, value) {
            const me = this;
            if (!me.vmconfig || !value) {
                return;
            }
            const dock = value !== 'board';
            const pcie = me.lookup('pcie');
            if (dock && !me.docked) {
                me.previousPcie = pcie.getValue();
                pcie.setValue(true);
            } else if (!dock && me.docked) {
                pcie.setValue(me.previousPcie);
            }
            me.docked = dock;
            pcie.setDisabled(
                dock || !PVE.qemu.Architecture.isQ35Machine(me.vmconfig.machine, me.getView().nodename),
            );
            me.lookup('dockNote').setVisible(dock);
            me.lookup('display').setDisabled(dock);
            me.getView().down('[name=x-vga]').setDisabled(dock);
            me.getViewModel().set('docked', dock);
            me.lookup('mdev').setDisabled(dock || !me.mdevAvailable);
        },

        selectorEnable: function (selector) {
            let me = this;
            me.pciDevChange(selector, selector.getValue());
        },

        updateAllFunctions: function () {
            let me = this;
            let mdev = me.lookup('mdev');
            let hasMDev = !mdev.isDisabled() && !!mdev.getValue();
            me.getViewModel().set('hasMDev', hasMDev);
            if (hasMDev) {
                me.lookup('all_functions').setValue(false);
            }
        },

        validateDisplayDevice: function () {
            let me = this;
            let field = me.lookup('display');
            if (field) {
                field.validate();
            }
            me.getView().down('[name=ramfb]')?.validate();
        },

        pciDevChange: function (pcisel, value) {
            let me = this;
            if (pcisel.isDisabled()) {
                return;
            }
            let mdevfield = me.lookup('mdev');
            if (!value) {
                me.mdevAvailable = false;
                if (!pcisel.isDisabled()) {
                    mdevfield.setDisabled(true);
                }
                return;
            }
            let pciDev = pcisel.getStore().getById(value);
            me.validateDisplayDevice();

            // Keep an existing profile editable when host support is temporarily unavailable.
            // Its store validates the profile, rather than silently dropping it during save.
            let configuredMDev =
                me.configuredMDev?.selector === pcisel.reference &&
                me.configuredMDev.value === value;
            let hasMDev = !!pciDev?.data.mdev || configuredMDev;
            me.mdevAvailable = hasMDev;
            mdevfield.setDisabled(me.docked || !hasMDev);
            if (!pciDev) {
                return;
            }

            let path = value;
            if (pciDev.data.map) {
                path = pciDev.data.id;
            }

            if (hasMDev) {
                mdevfield.setPciIdOrMapping(path);
            }
            if (pcisel.reference === 'selector') {
                let iommu = pciDev.data.iommugroup;
                if (iommu === -1) {
                    return;
                }
                // try to find out if there are more devices in that iommu group
                let id = path.substring(0, 5); // 00:00
                let count = 0;
                pcisel.getStore().each(({ data }) => {
                    if (data.iommugroup === iommu && data.id.substring(0, 5) !== id) {
                        count++;
                        return false;
                    }
                    return true;
                });
                me.lookup('group_warning').setVisible(count > 0);
            }
        },

        onGetValues: function (values) {
            let me = this;
            let view = me.getView();
            if (!view.confid) {
                for (let i = 0; i < PVE.Utils.hardware_counts.hostpci; i++) {
                    if (!me.vmconfig['hostpci' + i.toString()]) {
                        view.confid = 'hostpci' + i.toString();
                        break;
                    }
                }
                // FIXME: what if no confid was found??
            }

            values.host?.replace(/^0000:/, ''); // remove optional '0000' domain

            if (values.multifunction && values.host) {
                values.host = values.host.substring(0, values.host.indexOf('.')); // skip the '.X'
            }
            delete values.multifunction;

            if (values.rombar) {
                delete values.rombar;
            } else {
                values.rombar = 0;
            }

            if (!values.romfile) {
                delete values.romfile;
            }
            if (!values.display) {
                delete values.display;
                delete values.ramfb;
            } else if (!values.ramfb) {
                delete values.ramfb;
            }

            if (values.position && values.position !== 'board') {
                const [dock, slot] = values.position.split(':');
                values['tb-dock'] = dock;
                values['tb-slot'] = slot;
                values.pcie = 1;
                for (const key of ['x-vga', 'display', 'ramfb', 'mdev']) {
                    delete values[key];
                }
            }
            delete values.position;
            delete values.type;

            // Keep options configured outside this editor when replacing the property string.
            let original = PVE.Parser.parsePropertyString(me.vmconfig[view.confid], 'host');
            for (const key of ['legacy-igd', 'driver']) {
                if (original?.[key] !== undefined) {
                    values[key] = original[key];
                }
            }

            let ret = {};
            ret[view.confid] = PVE.Parser.printPropertyString(values, 'host');
            return ret;
        },
    },

    viewModel: {
        data: {
            isMapped: true,
            hasMDev: false,
            consoleDisplay: false,
            docked: false,
        },
    },

    setVMConfig: function (vmconfig) {
        return this.getController().setVMConfig(vmconfig);
    },

    onGetValues: function (values) {
        return this.getController().onGetValues(values);
    },

    initComponent: function () {
        let me = this;

        me.nodename = me.pveSelNode.data.node;
        if (!me.nodename) {
            throw 'no node name specified';
        }

        me.columnT = [
            {
                xtype: 'proxmoxKVComboBox',
                name: 'position',
                reference: 'position',
                fieldLabel: gettext('Connection location'),
                comboItems: [['board', gettext('Motherboard')]],
                allowBlank: false,
                hidden: true,
                listeners: { change: 'updatePosition' },
            },
            {
                xtype: 'displayfield',
                reference: 'dockNote',
                hidden: true,
                userCls: 'pmx-hint',
                value: gettext(
                    'Disconnecting the dock removes this card from the guest. The VM reserves it until shutdown. Stop using the card before disconnecting.',
                ),
            },
            {
                xtype: 'displayfield',
                reference: 'iommu_warning',
                hidden: true,
                columnWidth: 1,
                padding: '0 0 10 0',
                value:
                    'No IOMMU detected, please activate it.' +
                    'See Documentation for further information.',
                userCls: 'pmx-hint',
            },
            {
                xtype: 'displayfield',
                reference: 'group_warning',
                hidden: true,
                columnWidth: 1,
                padding: '0 0 10 0',
                itemId: 'iommuwarning',
                value: 'The selected Device is not in a separate IOMMU group, make sure this is intended.',
                userCls: 'pmx-hint',
            },
        ];

        me.column1 = [
            {
                xtype: 'radiofield',
                name: 'type',
                inputValue: 'mapped',
                checked: true,
                boxLabel: gettext('Mapped Device'),
                bind: {
                    value: '{isMapped}',
                },
            },
            {
                xtype: 'pvePCIMapSelector',
                fieldLabel: gettext('Device'),
                reference: 'mapped_selector',
                name: 'mapping',
                labelAlign: 'right',
                nodename: me.nodename,
                allowBlank: false,
                bind: {
                    disabled: '{!isMapped}',
                },
                listeners: {
                    change: 'pciDevChange',
                    enable: 'selectorEnable',
                },
            },
            {
                xtype: 'radiofield',
                name: 'type',
                inputValue: 'raw',
                boxLabel: gettext('Raw Device'),
            },
            {
                xtype: 'pvePCISelector',
                fieldLabel: gettext('Device'),
                name: 'host',
                reference: 'selector',
                nodename: me.nodename,
                labelAlign: 'right',
                allowBlank: false,
                disabled: true,
                bind: {
                    disabled: '{isMapped}',
                },
                onLoadCallBack: function (store, records, success) {
                    if (!success || !records.length) {
                        return;
                    }
                    me.lookup('iommu_warning').setVisible(
                        records.every((val) => val.data.iommugroup === -1),
                    );
                    me.getController().selectorEnable(me.lookup('selector'));
                },
                listeners: {
                    change: 'pciDevChange',
                    enable: 'selectorEnable',
                },
            },
            {
                xtype: 'proxmoxcheckbox',
                fieldLabel: gettext('All Functions'),
                reference: 'all_functions',
                disabled: true,
                labelAlign: 'right',
                name: 'multifunction',
                bind: {
                    disabled: '{isMapped || hasMDev}',
                },
                listeners: { change: 'validateDisplayDevice' },
            },
        ];

        me.column2 = [
            {
                xtype: 'pveMDevSelector',
                name: 'mdev',
                reference: 'mdev',
                disabled: true,
                fieldLabel: gettext('MDev Type'),
                nodename: me.nodename,
                listeners: {
                    change: 'updateAllFunctions',
                    enable: 'updateAllFunctions',
                    disable: 'updateAllFunctions',
                },
            },
            {
                xtype: 'proxmoxcheckbox',
                name: 'display',
                reference: 'display',
                fieldLabel: gettext('Console display'),
                bind: { value: '{consoleDisplay}' },
                listeners: { change: 'validateDisplayDevice' },
                getErrors: function () {
                    let errors = [];
                    let config = me.getController().vmconfig || {};
                    let original = PVE.Parser.parsePropertyString(config[me.confid], 'host');
                    if (
                        this.getValue() &&
                        PVE.Parser.parseBoolean(original?.['legacy-igd'], false)
                    ) {
                        errors.push(
                            gettext('Legacy IGD passthrough is incompatible with Console display.'),
                        );
                    }
                    let selector = me.lookup('selector');
                    let device = selector.getStore().getById(selector.getValue());
                    let allFunctions = me.lookup('all_functions');
                    if (allFunctions.getValue() && !allFunctions.isDisabled()) {
                        // The backend displays the first function of the whole-slot assignment.
                        let slot = selector.getValue()?.replace(/\.[0-9a-f]$/i, '');
                        let functions = selector
                            .getStore()
                            .getRange()
                            .filter((rec) => rec.data.id.startsWith(`${slot}.`))
                            .sort((a, b) => a.data.id.localeCompare(b.data.id));
                        device = functions[0] || device;
                    }
                    if (
                        this.getValue() &&
                        !selector.isDisabled() &&
                        device?.data.class &&
                        !/^0x03[0-9a-f]{4}$/i.test(device.data.class)
                    ) {
                        errors.push(gettext('Console display requires a graphics PCI device.'));
                    }
                    return errors;
                },
            },
            {
                xtype: 'proxmoxcheckbox',
                name: 'ramfb',
                fieldLabel: gettext('RAMFB boot display'),
                bind: { disabled: '{!consoleDisplay || docked}' },
                getErrors: function () {
                    if (!this.getValue() || !me.lookup('display').getValue()) {
                        return [];
                    }
                    let config = { ...me.getController().vmconfig };
                    // Use a free synthetic slot when adding a new assignment, without mutating confid.
                    let confid = me.confid || 'hostpci' + PVE.Utils.hardware_counts.hostpci;
                    config[confid] = 'display=1,ramfb=1';
                    let arch = PVE.qemu.Architecture.getGuestArchitecture(config.arch, me.nodename);
                    let valid = PVE.qemu.Architecture.validateDisplay(config, arch);
                    return valid === true ? [] : [valid];
                },
            },
            {
                xtype: 'proxmoxcheckbox',
                fieldLabel: gettext('Primary GPU'),
                name: 'x-vga',
            },
        ];

        me.advancedColumn1 = [
            {
                xtype: 'proxmoxcheckbox',
                fieldLabel: 'ROM-Bar',
                name: 'rombar',
            },
            {
                xtype: 'displayfield',
                submitValue: true,
                hidden: true,
                fieldLabel: 'ROM-File',
                reference: 'romfile',
                htmlEncode: true,
                name: 'romfile',
            },
            {
                xtype: 'textfield',
                name: 'vendor-id',
                fieldLabel: gettext('Vendor ID'),
                emptyText: gettext('From Device'),
                vtype: 'PciId',
                allowBlank: true,
                submitEmpty: false,
            },
            {
                xtype: 'textfield',
                name: 'device-id',
                fieldLabel: gettext('Device ID'),
                emptyText: gettext('From Device'),
                vtype: 'PciId',
                allowBlank: true,
                submitEmpty: false,
            },
        ];

        me.advancedColumn2 = [
            {
                xtype: 'proxmoxcheckbox',
                fieldLabel: 'PCI-Express',
                reference: 'pcie',
                name: 'pcie',
            },
            {
                xtype: 'textfield',
                name: 'sub-vendor-id',
                fieldLabel: gettext('Sub-Vendor ID'),
                emptyText: gettext('From Device'),
                vtype: 'PciId',
                allowBlank: true,
                submitEmpty: false,
            },
            {
                xtype: 'textfield',
                name: 'sub-device-id',
                fieldLabel: gettext('Sub-Device ID'),
                emptyText: gettext('From Device'),
                vtype: 'PciId',
                allowBlank: true,
                submitEmpty: false,
            },
        ];

        me.columnB = [
            {
                xtype: 'displayfield',
                userCls: 'pmx-hint',
                value: gettext(
                    'Console display is off by default. Enable it only on a GPU with VFIO display support, then set the VM display to Mediated/VFIO display. MDev Type selects an existing host vGPU profile; this does not enable unsupported hardware or drivers. Mapped devices and all alternatives are checked at startup.',
                ),
            },
            {
                xtype: 'displayfield',
                userCls: 'pmx-hint',
                value: gettext(
                    'RAMFB boot display is off by default and requires Console display and compatible UEFI firmware. Enable it on at most one GPU for boot graphics before the guest GPU driver loads. Device hotplug is unavailable. Shut down and start the VM to apply changes; migration and snapshots remain subject to VFIO and driver restrictions.',
                ),
            },
        ];

        me.callParent();
    },
});

Ext.define('PVE.qemu.PCIEdit', {
    extend: 'Proxmox.window.Edit',

    subject: gettext('PCI Device'),

    vmconfig: undefined,
    isAdd: true,

    initComponent: function () {
        let me = this;

        me.isCreate = !me.confid;

        let ipanel = Ext.create('PVE.qemu.PCIInputPanel', {
            confid: me.confid,
            pveSelNode: me.pveSelNode,
        });

        Ext.apply(me, {
            items: [ipanel],
        });

        me.callParent();

        me.load({
            success: ({ result }) => ipanel.setVMConfig(result.data),
        });
    },
});
