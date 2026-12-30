Ext.define('PVE.qemu.PCIInputPanel', {
    extend: 'Proxmox.panel.InputPanel',

    onlineHelp: 'qm_pci_passthrough_vm_config',

    controller: {
        xclass: 'Ext.app.ViewController',

        rawFunctions: function () {
            // Filtering the picker must not change the slot or IOMMU group membership.
            const data = this.lookup('selector').getStore().getData();
            return (data.getSource() || data).getRange();
        },

        firstFunction: function (slot) {
            return this.rawFunctions()
                .filter((rec) => rec.data.id.startsWith(slot + '.'))
                .sort((a, b) => a.data.id.localeCompare(b.data.id))[0];
        },

        resolveFunction: function (id) {
            return id.includes('.')
                ? this.lookup('selector').getStore().getById(id)
                : this.firstFunction(id);
        },

        updateGroupWarning: function () {
            const selector = this.lookup('selector');
            const warning = this.lookup('group_warning');
            const value = selector.getValue();
            if (selector.isDisabled() || typeof value !== 'string' || !value) {
                warning.hide();
                return;
            }
            const ids = value.split(';');
            const slots = new Set(ids.map((id) => id.split('.')[0]));
            const wholeSlot = ids.length === 1 && this.lookup('all_functions').getValue();
            const functions = this.rawFunctions();
            const groups = new Set();
            for (const { data } of functions) {
                const slot = data.id.split('.')[0];
                if (ids.includes(data.id) || ids.includes(slot) || (wholeSlot && slots.has(slot))) {
                    if (data.iommugroup != null && data.iommugroup !== -1) {
                        groups.add(data.iommugroup);
                    }
                }
            }
            warning.setVisible(
                functions.some(
                    ({ data }) => groups.has(data.iommugroup) && !slots.has(data.id.split('.')[0]),
                ),
            );
        },

        setVMConfig: function (vmconfig) {
            let me = this;
            let view = me.getView();
            let vm = me.getViewModel();
            me.vmconfig = vmconfig;

            let hostpci = me.vmconfig[view.confid] || '';

            let values = PVE.Parser.parsePropertyString(hostpci, 'host');
            if (values.host) {
                values.host = values.host
                    .toLowerCase()
                    .split(';')
                    .map((id) => (/^[0-9a-f]{4}:/.test(id) ? id : '0000:' + id))
                    .join(';');
                if (values.host.includes(';')) {
                    me.originalList = values.host;
                }
                if (/^[0-9a-f]{4}:[0-9a-f]{2}:[0-9a-f]{2}$/.test(values.host)) {
                    // The node's PCI list may omit function zero, e.g. a filtered ISA bridge.
                    me.originalSlot = values.host;
                    values.host = me.firstFunction(values.host)?.data.id ?? values.host;
                    values.multifunction = true;
                }
            }
            values[view.sourceField] = values.host ? 'raw' : 'mapped';
            me.configuredMDev = values.mdev
                ? {
                      selector: values.host ? 'selector' : 'mapped_selector',
                      value: values.host || values.mapping,
                  }
                : undefined;
            vm.set('isMapped', !values.host);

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
                        choices.push([
                            key,
                            id + ' · ' + gettext('Internal PCIe slot') + ' ' + slot,
                        ]);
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
                dock ||
                    !PVE.qemu.Architecture.isQ35Machine(me.vmconfig.machine, me.getView().nodename),
            );
            me.lookup('dockNote').setVisible(dock);
            me.lookup('display').setDisabled(dock);
            me.getView().down('[name=x-vga]').setDisabled(dock);
            me.getViewModel().set('docked', dock);
        },

        selectorEnable: function (selector) {
            let me = this;
            me.pciDevChange(selector, selector.getValue());
        },

        retryMDev: function (combo) {
            const store = combo.getStore();
            if (
                !combo.pciIdOrMapping ||
                store.getCount() ||
                store.isLoading() ||
                store.hasPendingLoad()
            ) {
                return;
            }
            const proxy = store.getProxy();
            store.load({
                callback: function (records, operation, success) {
                    if (
                        success &&
                        records.length &&
                        !combo.destroyed &&
                        combo.hasFocus &&
                        store.getProxy() === proxy
                    ) {
                        combo.expand();
                    }
                },
            });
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
            me.updateGroupWarning();
            const list = pcisel.reference === 'selector' && !!value && value === me.originalList;
            me.getViewModel().set('explicitFunctions', list);
            let mdevfield = me.lookup('mdev');
            // A profile belongs to its parent, even if two cards list the same type.
            const source = value && `${pcisel.reference}:${value}`;
            if (me.mdevSource && source !== me.mdevSource) {
                mdevfield.clearValue();
                // Detach the in-flight request even when the next card has no MDev API.
                mdevfield.getStore().setProxy({ type: 'memory' });
                mdevfield.getStore().removeAll();
                mdevfield.pciIdOrMapping = undefined;
            }
            me.mdevSource = source;
            if (!value) {
                mdevfield.setDisabled(true);
                return;
            }
            let pciDev = pcisel.getStore().getById(value);
            me.validateDisplayDevice();
            if (list) {
                mdevfield.setDisabled(true);
                me.lookup('all_functions').setValue(false);
                return;
            }

            // Keep an existing profile editable when host support is temporarily unavailable.
            // Its store validates the profile, rather than silently dropping it during save.
            let configuredMDev =
                me.configuredMDev?.selector === pcisel.reference &&
                me.configuredMDev.value === value;
            let hasMDev = !!pciDev?.data.mdev || configuredMDev;
            mdevfield.setDisabled(!hasMDev);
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

            if (values.multifunction && values.host && !values.host.includes(';')) {
                values.host = values.host.split('.')[0];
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
                for (const key of ['x-vga', 'display', 'ramfb']) {
                    delete values[key];
                }
            }
            delete values.position;
            delete values[view.sourceField];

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
            explicitFunctions: false,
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

        // Ext groups radios by name, including other open PCI editors.
        me.sourceField = me.getId() + '-source';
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
                name: me.sourceField,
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
                onLoadCallBack: function () {
                    me.getController().selectorEnable(me.lookup('mapped_selector'));
                },
                listeners: {
                    change: 'pciDevChange',
                    enable: 'selectorEnable',
                },
            },
            {
                xtype: 'radiofield',
                name: me.sourceField,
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
                isValueInStore: function (value) {
                    const controller = me.getController();
                    if (value && value === controller.originalList) {
                        return value.split(';').every((id) => controller.resolveFunction(id));
                    }
                    return Proxmox.form.ComboGrid.prototype.isValueInStore.call(this, value);
                },
                onLoadCallBack: function (store, records, success) {
                    if (!success || !records.length) {
                        return;
                    }
                    me.lookup('iommu_warning').setVisible(
                        records.every((val) => val.data.iommugroup === -1),
                    );
                    const controller = me.getController();
                    const selector = me.lookup('selector');
                    const slot = controller.originalSlot;
                    const selected = selector.getValue();
                    if (
                        slot &&
                        me.lookup('all_functions').getValue() &&
                        typeof selected === 'string' &&
                        selected.split('.')[0] === slot &&
                        !selector.isDirty()
                    ) {
                        const first = controller.firstFunction(slot);
                        if (first && first.data.id !== selected) {
                            selector.setValue(first.data.id);
                            selector.resetOriginalValue();
                        }
                    }
                    controller.selectorEnable(selector);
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
                    disabled: '{isMapped || hasMDev || explicitFunctions}',
                },
                listeners: {
                    change: function () {
                        me.getController().updateGroupWarning();
                        me.getController().validateDisplayDevice();
                    },
                },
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
                    beforequery: function ({ combo, forceAll }) {
                        if (forceAll) {
                            me.getController().retryMDev(combo);
                        }
                    },
                    // Alt+Down opens the picker directly without a beforequery event.
                    expand: 'retryMDev',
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
                    const host = selector.getValue();
                    let device =
                        typeof host === 'string' &&
                        me.getController().resolveFunction(host.split(';')[0]);
                    let allFunctions = me.lookup('all_functions');
                    if (allFunctions.getValue() && !allFunctions.isDisabled()) {
                        // The backend displays the first function of the whole-slot assignment.
                        let slot = selector.getValue()?.replace(/\.[0-9a-f]$/i, '');
                        device = me.getController().firstFunction(slot) || device;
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
        PVE.qemu.GroupPolicy.attach(me, 'pci');

        me.load({
            success: ({ result }) => ipanel.setVMConfig(result.data),
        });
    },
});
