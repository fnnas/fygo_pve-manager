Ext.define('PVE.qemu.SystemInputPanel', {
    extend: 'Proxmox.panel.InputPanel',
    xtype: 'pveQemuSystemPanel',

    onlineHelp: 'qm_system_settings',

    viewModel: {
        data: {
            efi: false,
            addefi: true,
            machineType: '__default__',
            displayType: '__default__',
        },

        formulas: {
            custom: (get) => get('machineType') === '__custom__',
            vfioDisplay: (get) => get('displayType') === 'mdev',
            ramfbDisplay: (get) => get('displayType') === 'ramfb',
            displayHint: (get) => PVE.Utils.kvm_vga_hints[get('displayType')] || '',
            efidisk: function (get) {
                return get('efi') && get('addefi');
            },
        },
    },

    onGetValues: function (values) {
        if (values.machine === '__custom__') {
            values.machine = values.custom_machine;
            if (!PVE.qemu.Architecture.getCustomMachine(values.machine, this.getViewModel().get('nodename'))) {
                throw gettext('No custom machine is available on this node.');
            }
        }
        delete values.custom_machine;
        if (values.vga && values.vga.substr(0, 6) === 'serial') {
            values['serial' + values.vga.substr(6, 1)] = 'socket';
        }

        delete values.hdimage;
        delete values.hdstorage;
        delete values.diskformat;

        delete values.preEnrolledKeys; // efidisk
        delete values.version; // tpmstate

        return values;
    },

    controller: {
        xclass: 'Ext.app.ViewController',

        scsihwChange: function (field, value) {
            var me = this;
            if (me.getView().insideWizard) {
                me.getViewModel().set('current.scsihw', value);
            }
        },

        biosChange: function (field, value) {
            var me = this;
            if (me.getView().insideWizard) {
                me.getViewModel().set('efi', value === 'ovmf');
            }
            if (me.getView().rendered) {
                me.getView().down('[name=vga]').validate();
            }
        },

        control: {
            pveScsiHwSelector: {
                change: 'scsihwChange',
            },
            pveQemuBiosSelector: {
                change: 'biosChange',
            },
            '#': {
                afterrender: 'setDefaults',
            },
        },

        setDefaults: function () {
            let me = this;
            let vm = this.getViewModel();

            let ostype = vm.get('current.ostype');
            let architecture = vm.get('current.architecture');

            let defaults = PVE.qemu.OSDefaults.getDefaults(ostype, architecture);
            if (ostype === 'win11') {
                me.lookup('addtpmbox').setValue(true);
            }

            me.lookup('machine').setValue(defaults.machine ?? '__default__');
            me.lookup('bios').setValue(defaults.bios ?? '__default__');
        },
    },

    column1: [
        {
            xtype: 'pveFilteredKVComboBox',
            value: '__default__',
            deleteEmpty: false,
            fieldLabel: gettext('Graphic card'),
            name: 'vga',
            comboItems: Object.entries(PVE.Utils.kvm_vga_drivers),
            allowedValuesPerCategory: PVE.qemu.Architecture.allowedDisplays,
            validator: function (value) {
                let valid = Proxmox.form.KVComboBox.prototype.validator.call(this, value);
                if (valid !== true) {
                    return valid;
                }
                let panel = this.up('pveQemuSystemPanel');
                if (!panel?.rendered) {
                    return true;
                }
                let bios = panel.down('[name=bios]');
                return PVE.qemu.Architecture.validateDisplay(
                    { vga: this.getValue(), bios: bios?.getValue() },
                    this.category,
                );
            },
            bind: { value: '{displayType}', category: '{current.architecture}' },
        },
        {
            xtype: 'displayfield',
            userCls: 'pmx-hint',
            bind: { value: '{displayHint}', hidden: '{!displayHint}' },
        },
        {
            xtype: 'displayfield',
            bind: { hidden: '{!vfioDisplay}' },
            userCls: 'pmx-hint',
            value: gettext(
                'Before starting the VM, add a graphics PCI device and enable Console display. Configure OpenGL and the render node in Hardware - Display after creation.',
            ),
        },
        {
            xtype: 'displayfield',
            bind: { hidden: '{!ramfbDisplay}' },
            userCls: 'pmx-hint',
            value: gettext('RAM framebuffer requires compatible UEFI firmware.'),
        },
        {
            xtype: 'pveQemuMachineSelector',
            name: 'machine',
            reference: 'machine',
            value: '__default__',
            fieldLabel: gettext('Machine'),
            bind: {
                category: '{current.architecture}',
                value: '{machineType}',
            },
            listeners: {
                change(field, value) {
                    const custom = value === '__custom__';
                    // The wizard checks all fields before deferred bindings are flushed.
                    field
                        .up('pveQemuSystemPanel')
                        .down('pveQemuCustomMachineSelector')
                        .setDisabled(!custom);
                    field.lookupViewModel().set('current.boardEnabled', custom);
                },
            },
        },
        {
            xtype: 'pveQemuCustomMachineSelector',
            listeners: {
                change(field, value) {
                    field.lookupViewModel().set('current.boardId', value);
                },
            },
            hidden: true,
            disabled: true,
            bind: {
                nodename: '{nodename}',
                arch: '{current.architecture}',
                hidden: '{!custom}',
                disabled: '{!custom}',
            },
        },
        {
            xtype: 'displayfield',
            userCls: 'pmx-hint',
            value: PVE.qemu.Architecture.customMachineHint,
            hidden: true,
            bind: { hidden: '{!custom}' },
        },
        {
            xtype: 'displayfield',
            value: gettext('Firmware'),
        },
        {
            xtype: 'pveQemuBiosSelector',
            name: 'bios',
            reference: 'bios',
            value: '__default__',
            fieldLabel: 'BIOS',
            bind: {
                category: '{current.architecture}',
            },
        },
        {
            xtype: 'proxmoxcheckbox',
            bind: {
                value: '{addefi}',
                hidden: '{!efi}',
                disabled: '{!efi}',
            },
            hidden: true,
            submitValue: false,
            disabled: true,
            fieldLabel: gettext('Add EFI Disk'),
        },
        {
            xtype: 'pveEFIDiskInputPanel',
            name: 'efidisk0',
            storageContent: 'images',
            bind: {
                nodename: '{nodename}',
                hidden: '{!efi}',
                disabled: '{!efidisk}',
            },
            autoSelect: false,
            disabled: true,
            hidden: true,
            hideSize: true,
            usesEFI: true,
        },
    ],

    column2: [
        {
            xtype: 'pveScsiHwSelector',
            name: 'scsihw',
            value: '__default__',
            bind: {
                category: '{current.architecture}',
                value: '{current.scsihw}',
            },
            fieldLabel: gettext('SCSI Controller'),
        },
        {
            xtype: 'proxmoxcheckbox',
            name: 'agent',
            value: true,
            uncheckedValue: 0,
            defaultValue: 0,
            deleteDefaultValue: true,
            fieldLabel: gettext('Qemu Agent'),
        },
        {
            // fake for spacing
            xtype: 'displayfield',
            value: ' ',
        },
        {
            xtype: 'proxmoxcheckbox',
            reference: 'addtpmbox',
            bind: {
                value: '{addtpm}',
            },
            submitValue: false,
            fieldLabel: gettext('Add TPM'),
        },
        {
            xtype: 'pveTPMDiskInputPanel',
            name: 'tpmstate0',
            storageContent: 'images',
            bind: {
                nodename: '{nodename}',
                hidden: '{!addtpm}',
                disabled: '{!addtpm}',
            },
            disabled: true,
            hidden: true,
        },
    ],
});
