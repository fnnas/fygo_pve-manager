/* 'change' property is assigned a string and then a function */
Ext.define('PVE.qemu.HDInputPanel', {
    extend: 'Proxmox.panel.InputPanel',
    alias: 'widget.pveQemuHDInputPanel',
    onlineHelp: 'qm_hard_disk',

    insideWizard: false,

    unused: false, // ADD usused disk imaged

    importDisk: false, // use import options
    importSelection: undefined, // preselect a disk to import

    emmcDefaultBootSize: 4096, // KiB for each boot partition

    vmconfig: {}, // used to select usused disks

    viewModel: {
        data: {
            isSCSI: false,
            isVirtIO: false,
            isSCSISingle: false,
            isNVMe: false,
            hasThunderboltDock: false,
            nvmeIsChild: false,
            hasBoardSlots: false,
            usesDock: false,
            nvmeZoned: false,
            nvmeFDP: false,
            nvmeCMB: false,
            nvmeMultipath: false,
            nvmeCopy: false,
            nvmeMetadata: false,
            nvmeProtection: false,
            nvmeSRIOV: false,
            isUSB: false,
            isEMMC: false,
            isSDCard: false,
        },
    },

    controller: {
        xclass: 'Ext.app.ViewController',

        onControllerChange: function (field) {
            let me = this;
            let vm = this.getViewModel();

            let value = field.getValue();
            vm.set('isSCSI', value.match(/^scsi/));
            vm.set('isVirtIO', value.match(/^virtio/));
            vm.set('isNVMe', value.match(/^nvme/));
            vm.set('isUSB', value.match(/^usbdisk/));
            vm.set('isEMMC', value.match(/^emmc/));
            vm.set('isSDCard', value.match(/^sdcard/));

            me.getView().updateEMMCDiskSizeField();
            me.getView().updateDiscardDefault();
            me.fireIdChange();
        },

        fireIdChange: function () {
            let view = this.getView();
            view.fireEvent('diskidchange', view, view.bussel.getConfId());
            view.lookup('nvmeOwner')?.fireEvent('change');
        },

        control: {
            'field[name=controller]': {
                change: 'onControllerChange',
                afterrender: 'onControllerChange',
            },
            'field[name=usbPort], field[name=boardSlot]': {
                change(field) {
                    const view = this.getView();
                    if (view.insideWizard && view.rendered && !view.destroying) {
                        const wizard = view.up('pveMultiHDPanel');
                        Ext.defer(() => {
                            if (wizard && !wizard.destroyed && !wizard.destroying) {
                                wizard.getController().updateVMConfig();
                            }
                        }, 10);
                    }
                },
            },
            'field[name=deviceid]': {
                change: 'fireIdChange',
            },
            'field[name=scsiController]': {
                change: function (f, value) {
                    let vm = this.getViewModel();
                    vm.set('isSCSISingle', value === 'virtio-scsi-single');
                },
            },
        },

        init: function (view) {
            var vm = this.getViewModel();
            if (view.isCreate) {
                vm.set('isIncludedInBackup', true);
            }
            if (view.confid) {
                vm.set('isSCSI', view.confid.match(/^scsi/));
                vm.set('isVirtIO', view.confid.match(/^virtio/));
                vm.set('isNVMe', view.confid.match(/^nvme/));
                vm.set('isUSB', view.confid.match(/^usbdisk/));
                vm.set('isEMMC', view.confid.match(/^emmc/));
                vm.set('isSDCard', view.confid.match(/^sdcard/));
            }
        },
    },

    updateDiscardDefault: function () {
        const me = this;
        if (!me.isCreate || me.unused || me.importDisk || me.preserveDiscard) {
            return;
        }
        const discard = me.lookup('discard');
        const storage = me.down('field[name=hdstorage]');
        if (!discard || !storage) {
            return;
        }
        const bus = me.bussel?.down('field[name=controller]')?.getValue() ?? me.confid;
        const supportedBus = /^(sata|scsi|virtio|nvme|usbdisk)/.test(bus ?? '');
        const record = storage.getStore().getById(storage.getValue());
        const type = record?.get('type');
        const format = me.down('field[name=diskformat]')?.getValue();
        const image = me.down('field[name=hdimage]');
        const existingImage = image && !image.disabled;
        const supportsQcow2 =
            record?.data.formats?.supported?.includes('qcow2') ?? record?.data.format?.[0]?.qcow2;
        const thin =
            ['lvmthin', 'zfspool', 'rbd', 'btrfs'].includes(type) ||
            (supportsQcow2 && format === 'qcow2');
        // Backends without known thin support and existing images stay opt-in.
        // Automatic changes must not replace an explicit checkbox choice.
        me.settingDiscardDefault = true;
        discard.setValue(supportedBus && (me.discardUserValue ?? (thin && !existingImage)));
        me.settingDiscardDefault = false;
    },

    updateThunderboltDocks: function () {
        const me = this;
        const field = me.lookup('nvmeDock');
        if (!field) {
            return;
        }
        const confid = me.unused ? me.bussel?.getConfId() : me.confid;
        const available = PVE.qemu.Thunderbolt.availablePorts(me.vmconfig, confid, true);
        const docks = Object.keys(me.vmconfig)
            .filter((key) => /^tbdock[0-3]$/.test(key) && me.vmconfig[key])
            .sort();
        const integrated = new Map();
        for (const [key, value] of Object.entries(me.vmconfig)) {
            if (/^nvme\d+$/.test(key) && value) {
                const drive = PVE.Parser.parseQemuDrive(key, value);
                if (drive?.['nvme-dock'] && !drive['nvme-dock-port']) {
                    integrated.set(drive['nvme-dock'], key);
                }
            }
        }
        const builtInChoices = docks
            .filter(
                (dock) =>
                    (integrated.get(dock) === confid && integrated.has(dock)) ||
                    (!integrated.has(dock) &&
                        !PVE.qemu.Thunderbolt.supportsDownstream(me.vmconfig, dock)),
            )
            .map((dock) => [dock, dock + ' · ' + gettext('Built-in NVMe')]);
        const selected = field.getValue() ?? '';
        const choices = [...builtInChoices, ...available];
        const saved = confid && PVE.Parser.parseQemuDrive(confid, me.vmconfig[confid]);
        if (saved?.['nvme-dock'] && saved['nvme-dock-port']) {
            const port = saved['nvme-dock'] + ':' + saved['nvme-dock-port'];
            if (!choices.some(([key]) => key === port)) {
                choices.push([port, port + ' · ' + gettext('Configured port')]);
            }
        }
        field.setComboItems([['', gettext('Direct PCIe connection')], ...choices]);
        field.setValue(choices.some(([key]) => key === selected) ? selected : '');
        me.getViewModel().set('hasThunderboltDock', docks.length > 0);
    },

    updateEMMCDiskSizeField: function () {
        const me = this;
        if (!me.isCreate || me.unused || me.importDisk) {
            return;
        }
        const field = me.down('field[name=disksize]');
        if (!field) {
            return;
        }
        if (!field.emmcOriginalOptions) {
            const original = {
                decimalPrecision: field.decimalPrecision,
                minValue: field.minValue,
                maxValue: field.maxValue,
                validator: field.validator,
            };
            field.emmcOriginalOptions = original;
            field.validator = function (value) {
                const result = original.validator?.call(this, value) ?? true;
                if (result !== true || !me.getViewModel().get('isEMMC')) {
                    return result;
                }
                const bytes = this.parseValue(value) * 1024 ** 3;
                return (
                    (Number.isSafeInteger(bytes) &&
                        bytes % 512 === 0 &&
                        (bytes > 2 * 1024 ** 3 || Number.isInteger(Math.log2(bytes)))) ||
                    gettext(
                        'The eMMC user area must be a power of two up to 2 GiB, or a multiple of 512 bytes above 2 GiB.',
                    )
                );
            };
        }
        const emmc = !!me.getViewModel().get('isEMMC');
        const original = field.emmcOriginalOptions;
        const bootBytes = Number(me.down('field[name=emmcBootSize]')?.getValue() || 0) * 1024;
        // A 512-byte capacity step in GiB needs up to 21 decimal places.
        field.decimalPrecision = emmc ? 21 : original.decimalPrecision;
        field.setMinValue(
            emmc ? Math.max(2 * 1024 ** 2, bootBytes) / 1024 ** 3 : original.minValue,
        );
        field.setMaxValue(emmc ? (0xffffffff * 512) / 1024 ** 3 : original.maxValue);
        field.validate();
    },

    onGetValues: function (values) {
        var me = this;

        var params = {};
        var confid = me.confid || values.controller + values.deviceid;

        if (me.unused) {
            me.drive.file = me.vmconfig[values.unusedId];
            confid = values.controller + values.deviceid;
        } else if (me.isCreate) {
            if (values.hdimage) {
                me.drive.file = values.hdimage;
            } else {
                let disksize = values['import-from'] ? 0 : values.disksize;
                me.drive.file = `${values.hdstorage}:${disksize}`;
                PVE.Utils.propertyStringSet(me.drive, values['import-from'], 'import-from');
            }
            me.drive.format = values.diskformat;
        }

        PVE.Utils.propertyStringSet(me.drive, !values.backup, 'backup', '0');
        PVE.Utils.propertyStringSet(me.drive, values.disconnected, 'disconnected', '1');
        PVE.Utils.propertyStringSet(me.drive, values.noreplicate, 'replicate', 'no');
        PVE.Utils.propertyStringSet(me.drive, values.discard, 'discard', 'on');
        PVE.Utils.propertyStringSet(me.drive, values.ssd, 'ssd', 'on');
        PVE.Utils.propertyStringSet(me.drive, values.iothread, 'iothread', 'on');
        PVE.Utils.propertyStringSet(me.drive, values.readOnly, 'ro', 'on');
        PVE.Utils.propertyStringSet(me.drive, values.cache, 'cache');
        PVE.Utils.propertyStringSet(me.drive, values.aio, 'aio');
        if (/^usbdisk/.test(confid) && values.usbPort && values.usbPort !== 'auto') {
            me.drive['usb-port'] = values.usbPort;
        } else {
            delete me.drive['usb-port'];
        }
        if (confid.match(/^usbdisk/)) {
            PVE.Utils.propertyStringSet(me.drive, !values.removable, 'removable', '0');
            for (const [key, value] of [
                ['serial', values.usbSerial],
                ['model', values.usbModel],
            ]) {
                if (
                    value !== undefined &&
                    value !== PVE.qemu.NVMe.decodeIdentity(me.drive[key] ?? '')
                ) {
                    PVE.Utils.propertyStringSet(me.drive, encodeURIComponent(value), key);
                }
            }
        } else {
            delete me.drive.removable;
        }

        ['mbps_rd', 'mbps_wr', 'iops_rd', 'iops_wr'].forEach((name) => {
            let burst_name = `${name}_max`;
            PVE.Utils.propertyStringSet(me.drive, values[name], name);
            PVE.Utils.propertyStringSet(me.drive, values[burst_name], burst_name);
        });

        const emmcOptions = [
            'boot-partition-size',
            'rpmb-partition-size',
            'boot-config',
            'auth-key',
            'cid',
        ];
        if (/^emmc/.test(confid)) {
            const bootSize = Number(values.emmcBootSize || 0) * 1024;
            const rpmbSize = Number(values.emmcRpmbSize || 0) * 1024;
            const bootConfig =
                Number(values.emmcPartition || 0) |
                (Number(values.emmcBoot || 0) << 3) |
                (values.emmcBootAck ? 64 : 0);
            PVE.Utils.propertyStringSet(me.drive, bootSize, 'boot-partition-size');
            PVE.Utils.propertyStringSet(me.drive, rpmbSize, 'rpmb-partition-size');
            PVE.Utils.propertyStringSet(me.drive, bootConfig, 'boot-config');
            PVE.Utils.propertyStringSet(me.drive, values.emmcAuthKey, 'auth-key');
            PVE.Utils.propertyStringSet(
                me.drive,
                PVE.qemu.DiskIdentity.cardCid('emmc', values.emmcCid, values),
                'cid',
            );
            ['discard', 'ssd', 'iothread', 'ro', 'serial', 'rerror', 'werror'].forEach(
                (name) => delete me.drive[name],
            );
            if (me.isCreate && !me.unused && !values.hdimage && !values['import-from']) {
                // The size field specifies user capacity. The API takes the whole image size.
                const imageGiB = Number(values.disksize) + (2 * bootSize + rpmbSize) / 1024 ** 3;
                me.drive.file = `${values.hdstorage}:${imageGiB}`;
            }
        } else {
            emmcOptions.forEach((name) => delete me.drive[name]);
        }

        PVE.qemu.SDCard.applyValues(me.drive, values, confid);
        PVE.qemu.NVMe.applyValues(me.drive, values, confid);
        delete me.drive['nvme-dock'];
        delete me.drive['nvme-dock-port'];
        if (/^nvme\d+$/.test(confid) && values.nvmeDock) {
            const [dock, port] = values.nvmeDock.split(':');
            me.drive['nvme-dock'] = dock;
            if (port) {
                me.drive['nvme-dock-port'] = port;
            }
        }
        const health = me.down('pveDiskHealth').encoded();
        if (health) {
            me.drive.health = health;
        } else {
            delete me.drive.health;
        }
        const layout = me.down('pveDiskLayout')?.encoded();
        const drive = layout && !values.hdimage && !values['import-from']
            ? { ...me.drive, 'init-layout': layout } : me.drive;
        params[confid] = PVE.Parser.printQemuDrive(drive);

        return params;
    },

    updateVMConfig: function (vmconfig) {
        var me = this;
        me.vmconfig = vmconfig;
        me.bussel?.updateVMConfig(vmconfig);
        me.updateNVMeControllers();
        me.updateThunderboltDocks();
    },

    setVMConfig: function (vmconfig) {
        var me = this;

        me.vmconfig = vmconfig;

        if (me.bussel) {
            me.bussel.setVMConfig(vmconfig);
            me.scsiController.setValue(vmconfig.scsihw);
        }
        if (me.unusedDisks) {
            let disklist = [];
            Ext.Object.each(vmconfig, function (key, value) {
                if (key.match(/^unused\d+$/)) {
                    disklist.push([key, value]);
                }
            });
            me.unusedDisks.store.loadData(disklist);
            me.unusedDisks.setValue(me.confid);
        }
        me.updateNVMeControllers();
        me.updateThunderboltDocks();
    },

    updateNVMeControllers: function () {
        const me = this;
        const wizard = me.insideWizard ? me.up('pveMultiHDPanel') : undefined;
        // The wizard maps disk names to card IDs, not serialized drive options.
        const vmconfig = wizard ? wizard.getController().getVMConfig(true) : me.vmconfig;
        const nvmeControllers = [['__default__', gettext('Dedicated controller')]];
        Object.entries(vmconfig).forEach(([id, value]) => {
            if (!/^nvme\d+$/.test(id)) {
                return;
            }
            const panel = wizard?.getComponent(value);
            if (wizard && (!panel || panel === me)) {
                return;
            }
            const drive = panel
                ? { 'nvme-controller': panel.lookup('nvmeOwner')?.getValue() }
                : PVE.Parser.parseQemuDrive(id, value);
            if (drive?.['nvme-dock'] || panel?.lookup('nvmeDock')?.getValue()) {
                return;
            }
            const owner = drive?.['nvme-controller'];
            const index = id.slice(4);
            if (
                drive &&
                (owner === undefined ||
                    owner === null ||
                    owner === '' ||
                    Number(owner) === Number(index))
            ) {
                nvmeControllers.push([index, id]);
            }
        });
        me.lookup('nvmeOwner')?.setComboItems(nvmeControllers);
        const config = { ...me.vmconfig, nodename: me.nodename ?? me.vmconfig?.nodename };
        const ports = PVE.qemu.Board.storagePorts(config, me.confid, wizard);
        me.getViewModel().set('hasBoardSlots', !!PVE.qemu.Board.profile(config));
        me.lookup('boardSlot')?.setComboItems([['auto', gettext('Automatic')], ...ports.nvme]);
        me.lookup('usbPort')?.setComboItems([['auto', gettext('Automatic')], ...ports.usb]);
    },

    setDrive: function (drive) {
        var me = this;

        me.preserveDiscard = true;
        me.drive = drive;

        var values = {};
        var match = drive.file.match(/^([^:]+):/);
        if (match) {
            values.hdstorage = match[1];
        }

        values.hdimage = drive.file;
        values.backup = PVE.Parser.parseBoolean(drive.backup, 1);
        values.noreplicate = !PVE.Parser.parseBoolean(drive.replicate, 1);
        values.diskformat = drive.format || 'raw';
        values.cache = drive.cache || '__default__';
        values.discard = drive.discard === 'on';
        values.ssd = PVE.Parser.parseBoolean(drive.ssd);
        values.iothread = PVE.Parser.parseBoolean(drive.iothread);
        values.disconnected = PVE.Parser.parseBoolean(drive.disconnected);
        values.readOnly = PVE.Parser.parseBoolean(drive.ro);
        values.aio = drive.aio || '__default__';
        values.removable = PVE.Parser.parseBoolean(drive.removable, 1);
        values.usbPort = drive['usb-port'] ?? 'auto';
        values.boardSlot = drive['nvme-slot'] === undefined ? 'auto' : String(drive['nvme-slot']);
        values.usbSerial = PVE.qemu.NVMe.decodeIdentity(drive.serial ?? '');
        values.usbModel = PVE.qemu.NVMe.decodeIdentity(drive.model ?? '');
        // Attaching an existing image uses the same defaults as creating one,
        // unless it already declares an eMMC layout (including explicit zeroes).
        const emmcBootSize =
            me.isCreate &&
            !['boot-partition-size', 'rpmb-partition-size', 'boot-config', 'auth-key'].some(
                (name) => drive[name] !== undefined,
            )
                ? me.emmcDefaultBootSize
                : 0;
        values.emmcBootSize = Number(drive['boot-partition-size'] ?? emmcBootSize * 1024) / 1024;
        values.emmcRpmbSize = Number(drive['rpmb-partition-size'] ?? 0) / 1024;
        const bootConfig = Number(drive['boot-config'] || 0);
        values.emmcPartition = String(bootConfig & 7);
        values.emmcBoot = String((bootConfig >> 3) & 7);
        values.emmcBootAck = !!(bootConfig & 64);
        values.emmcAuthKey = drive['auth-key'] || '';
        values.emmcCid = drive.cid || '';
        values.cardModel = values.cardRevision = values.cardSerial = '';
        const type = /^sdcard/.test(me.confid ?? '') ? 'sdcard' : 'emmc';
        if (/^(?:emmc|sdcard)/.test(me.confid ?? '')) {
            PVE.qemu.DiskIdentity.showCardIdentity(me, type, drive.cid);
        }
        Object.assign(values, PVE.qemu.SDCard.loadValues(drive));
        Object.assign(values, PVE.qemu.NVMe.loadValues(drive));
        values.nvmeDock = drive['nvme-dock'] ?? '';
        if (drive['nvme-dock-port']) {
            values.nvmeDock += ':' + drive['nvme-dock-port'];
        }

        for (const name of [
            'mbps_rd',
            'mbps_wr',
            'iops_rd',
            'iops_wr',
            'mbps_rd_max',
            'mbps_wr_max',
            'iops_rd_max',
            'iops_wr_max',
        ]) {
            // Zero means unlimited/default, represented by an empty field.
            values[name] = Number(drive[name]) === 0 ? null : drive[name];
        }

        me.setValues(values);
        me.down('pveDiskHealth').refreshBus(drive.health || '');
    },

    setNodename: function (nodename) {
        var me = this;
        me.nodename = nodename;
        me.down('#hdstorage').setNodename(nodename);
        me.down('#hdimage').setStorage(undefined, nodename);

        me.down('pveDiskLayout')?.setNode(nodename);
        me.lookup('new-disk')?.setNodename(nodename);
        me.lookup('import-source')?.setNodename(nodename);
        me.lookup('import-source-file')?.setNodename(nodename);
        me.lookup('import-target')?.setNodename(nodename);
        me.lookup('controllerSelector')?.setNodename(nodename);
    },

    hasAdvanced: true,

    initComponent: function () {
        var me = this;

        me.drive = {};

        let column1 = [];
        let column2 = [];

        let advancedColumn1 = [];
        let advancedColumn2 = [];

        if (!me.confid || me.unused) {
            me.bussel = Ext.create('PVE.form.ControllerSelector', {
                reference: 'controllerSelector',
                vmconfig: me.vmconfig,
                nodename: me.nodename,
                selectFree: true,
            });
            column1.push(me.bussel);

            me.scsiController = Ext.create('Ext.form.field.Display', {
                fieldLabel: gettext('SCSI Controller'),
                reference: 'scsiController',
                name: 'scsiController',
                bind: me.insideWizard
                    ? {
                          value: '{current.scsihw}',
                          visible: '{isSCSI}',
                      }
                    : {
                          visible: '{isSCSI}',
                      },
                renderer: PVE.Utils.render_scsihw,
                submitValue: false,
                hidden: true,
            });
            column1.push(me.scsiController);
        }

        if (me.unused) {
            me.unusedDisks = Ext.create('Proxmox.form.KVComboBox', {
                name: 'unusedId',
                fieldLabel: gettext('Disk image'),
                matchFieldWidth: false,
                listConfig: {
                    width: 350,
                },
                data: [],
                allowBlank: false,
            });
            column1.push(me.unusedDisks);
        } else if (me.isCreate) {
            if (!me.importDisk) {
                column1.push({
                    reference: 'new-disk',
                    xtype: 'pveDiskStorageSelector',
                    storageContent: 'images',
                    name: 'disk',
                    nodename: me.nodename,
                    autoSelect: me.insideWizard,
                });
            } else {
                if (me.importSelection) {
                    column1.push({
                        xtype: 'displayfield',
                        fieldLabel: gettext('Selected Image'),
                        value: me.importSelection,
                    });
                    column1.push({
                        xtype: 'hiddenfield',
                        name: 'import-from',
                        value: me.importSelection,
                    });
                } else {
                    column1.push({
                        xtype: 'pveStorageSelector',
                        reference: 'import-source',
                        fieldLabel: gettext('Import Storage'),
                        name: 'import-source-storage',
                        storageContent: 'import',
                        nodename: me.nodename,
                        autoSelect: me.insideWizard,
                        disabled: false,
                        listeners: {
                            change: function (_selector, storage) {
                                me.lookup('import-source-file').setStorage(storage);
                                me.lookup('import-source-file').setDisabled(!storage);
                            },
                        },
                    });
                    column1.push({
                        xtype: 'pveFileSelector',
                        reference: 'import-source-file',
                        fieldLabel: gettext('Select Image'),
                        storageContent: 'import',
                        name: 'import-from',
                        filter: (rec) => ['qcow2', 'vmdk', 'raw'].indexOf(rec?.data?.format) !== -1,
                        nodename: me.nodename,
                    });
                }
                column1.push({
                    xtype: 'pveDiskStorageSelector',
                    reference: 'import-target',
                    storageLabel: gettext('Target Storage'),
                    hideSize: true,
                    storageContent: 'images',
                    name: 'disk',
                    nodename: me.nodename,
                    autoSelect: me.insideWizard,
                });
            }
        } else {
            column1.push({
                xtype: 'textfield',
                disabled: true,
                submitValue: false,
                fieldLabel: gettext('Disk image'),
                name: 'hdimage',
            });
        }

        column2.push(
            {
                xtype: 'CacheTypeSelector',
                name: 'cache',
                value: '__default__',
                fieldLabel: gettext('Cache'),
            },
            {
                xtype: 'proxmoxcheckbox',
                fieldLabel: gettext('Discard'),
                reference: 'discard',
                name: 'discard',
                bind: {
                    disabled: '{isEMMC || isSDCard}',
                },
            },
            {
                xtype: 'proxmoxcheckbox',
                name: 'iothread',
                fieldLabel: 'IO thread',
                clearOnDisable: true,
                bind:
                    me.insideWizard || me.isCreate
                        ? {
                              disabled: '{!isVirtIO && !isSCSI}',
                              // Checkbox.setValue handles Arrays in a different way, therefore cast to bool
                              value: '{!!isVirtIO || (isSCSI && isSCSISingle)}',
                          }
                        : {
                              disabled: '{!isVirtIO && !isSCSI}',
                          },
            },
        );

        advancedColumn1.push(
            {
                xtype: 'proxmoxcheckbox',
                fieldLabel: gettext('Disconnect'),
                name: 'disconnected',
                autoEl: {
                    tag: 'div',
                    'data-qtip': gettext(
                        'Keep the disk configured. Unmount it in the guest before disconnecting. The device type and hotplug settings determine when the change takes effect.',
                    ),
                },
            },
            {
                xtype: 'proxmoxcheckbox',
                fieldLabel: gettext('SSD emulation'),
                name: 'ssd',
                clearOnDisable: true,
                bind: {
                    disabled: '{isVirtIO || isNVMe || isUSB || isEMMC || isSDCard}',
                },
            },
            {
                xtype: 'proxmoxcheckbox',
                name: 'readOnly', // `ro` in the config, we map in get/set values
                defaultValue: 0,
                fieldLabel: gettext('Read-only'),
                clearOnDisable: true,
                bind: {
                    disabled: '{!isVirtIO && !isSCSI && !isUSB && !isNVMe}',
                },
            },
            {
                xtype: 'proxmoxKVComboBox',
                name: 'usbPort',
                reference: 'usbPort',
                fieldLabel: gettext('USB controller and port'),
                value: 'auto',
                deleteEmpty: false,
                comboItems: [['auto', gettext('Automatic')]],
                bind: { disabled: '{!isUSB}', hidden: '{!isUSB}' },
            },
            {
                xtype: 'proxmoxcheckbox',
                name: 'removable',
                fieldLabel: gettext('Removable'),
                value: true,
                bind: {
                    disabled: '{!isUSB}',
                    hidden: '{!isUSB}',
                },
            },
        );

        advancedColumn2.push(
            {
                xtype: 'proxmoxcheckbox',
                fieldLabel: gettext('Backup'),
                autoEl: {
                    tag: 'div',
                    'data-qtip': gettext('Include volume in backup job'),
                },
                name: 'backup',
                value: !!me.isCreate,
                bind: {
                    value: '{isIncludedInBackup}',
                },
            },
            {
                xtype: 'proxmoxcheckbox',
                fieldLabel: gettext('Skip replication'),
                name: 'noreplicate',
            },
            {
                xtype: 'proxmoxKVComboBox',
                name: 'aio',
                fieldLabel: gettext('Async IO'),
                allowBlank: false,
                value: '__default__',
                comboItems: [
                    ['__default__', Proxmox.Utils.defaultText + ' (io_uring)'],
                    ['io_uring', 'io_uring'],
                    ['native', 'native'],
                    ['threads', 'threads'],
                ],
            },
        );

        let labelWidth = 140;

        let bwColumn1 = [
            {
                xtype: 'numberfield',
                name: 'mbps_rd',
                minValue: 1 / 1024 ** 2,
                maxValue: 1e15 / 1024 ** 2,
                decimalPrecision: 20,
                step: 1,
                fieldLabel: gettext('Read limit') + ' (MB/s)',
                labelWidth: labelWidth,
                emptyText: gettext('unlimited'),
            },
            {
                xtype: 'numberfield',
                name: 'mbps_wr',
                minValue: 1 / 1024 ** 2,
                maxValue: 1e15 / 1024 ** 2,
                decimalPrecision: 20,
                step: 1,
                fieldLabel: gettext('Write limit') + ' (MB/s)',
                labelWidth: labelWidth,
                emptyText: gettext('unlimited'),
            },
            {
                xtype: 'proxmoxintegerfield',
                name: 'iops_rd',
                minValue: 1,
                maxValue: 1e15,
                step: 10,
                fieldLabel: gettext('Read limit') + ' (ops/s)',
                labelWidth: labelWidth,
                emptyText: gettext('unlimited'),
            },
            {
                xtype: 'proxmoxintegerfield',
                name: 'iops_wr',
                minValue: 1,
                maxValue: 1e15,
                step: 10,
                fieldLabel: gettext('Write limit') + ' (ops/s)',
                labelWidth: labelWidth,
                emptyText: gettext('unlimited'),
            },
        ];

        let bwColumn2 = [
            {
                xtype: 'numberfield',
                name: 'mbps_rd_max',
                minValue: 1 / 1024 ** 2,
                maxValue: 1e15 / 1024 ** 2,
                decimalPrecision: 20,
                step: 1,
                fieldLabel: gettext('Read max burst') + ' (MB)',
                labelWidth: labelWidth,
                emptyText: gettext('default'),
            },
            {
                xtype: 'numberfield',
                name: 'mbps_wr_max',
                minValue: 1 / 1024 ** 2,
                maxValue: 1e15 / 1024 ** 2,
                decimalPrecision: 20,
                step: 1,
                fieldLabel: gettext('Write max burst') + ' (MB)',
                labelWidth: labelWidth,
                emptyText: gettext('default'),
            },
            {
                xtype: 'proxmoxintegerfield',
                name: 'iops_rd_max',
                minValue: 1,
                maxValue: 1e15,
                step: 10,
                fieldLabel: gettext('Read max burst') + ' (ops)',
                labelWidth: labelWidth,
                emptyText: gettext('default'),
            },
            {
                xtype: 'proxmoxintegerfield',
                name: 'iops_wr_max',
                minValue: 1,
                maxValue: 1e15,
                step: 10,
                fieldLabel: gettext('Write max burst') + ' (ops)',
                labelWidth: labelWidth,
                emptyText: gettext('default'),
            },
        ];

        bwColumn1.forEach((config) => {
            config.listeners = {
                change: (field) => me.down(`field[name=${field.name}_max]`)?.validate(),
            };
        });
        bwColumn2.forEach((config) => {
            const rateName = config.name.slice(0, -4);
            config.validator = (value) => {
                if (Ext.isEmpty(value)) {
                    return true;
                }
                const rate = me.down(`field[name=${rateName}]`)?.getValue();
                if (!rate) {
                    return gettext('Set the corresponding limit before configuring a burst.');
                }
                return (
                    Number(value) >= Number(rate) ||
                    gettext(
                        'The burst value must be greater than or equal to the corresponding limit.',
                    )
                );
            };
        });

        // Default all new attachments to 4 MiB per boot area, with RPMB disabled.
        // setDrive preserves any layout already declared by an existing image.
        const emmcBootSize = me.isCreate ? me.emmcDefaultBootSize : 0;
        const partitionSizeField = (name, fieldLabel, maxValue, value = 0) => ({
            xtype: 'proxmoxintegerfield',
            name,
            fieldLabel,
            labelWidth: 150,
            value,
            minValue: 0,
            maxValue,
            step: 128,
            allowBlank: false,
            validator: (value) =>
                Number(value) % 128 === 0 || gettext('Must be a multiple of 128 KiB.'),
            listeners: {
                change: () => {
                    ['emmcBoot', 'emmcPartition', 'emmcAuthKey'].forEach((field) =>
                        me.down(`field[name=${field}]`)?.validate(),
                    );
                    me.updateEMMCDiskSizeField();
                },
            },
            bind: { disabled: '{!isEMMC}' },
        });
        const needsPartition = (value, name) => {
            const size = Number(me.down(`field[name=${name}]`)?.getValue() || 0);
            return value && !size
                ? gettext('Configure the corresponding partition size first.')
                : true;
        };

        const cardIdentityDisabled = '{!isEMMC && !isSDCard}';
        const identityDisabled = '{!isEMMC && !isSDCard && !isNVMe && !isUSB}';
        const nvmeIdentityFields = [];
        const nvmePanel = PVE.qemu.NVMe.createPanel(me, nvmeIdentityFields);
        const identityPanel = {
            title: gettext('Custom information'),
            xtype: 'inputpanel',
            reference: 'diskIdentityPanel',
            tabConfig: { hidden: true },
            bind: { disabled: identityDisabled },
            column1: [
                ...PVE.qemu.DiskIdentity.cardFields(me, cardIdentityDisabled),
                ...nvmeIdentityFields,
                {
                    xtype: 'textfield',
                    name: 'usbModel',
                    fieldLabel: gettext('Model'),
                    emptyText: gettext('Default'),
                    validator: (value) =>
                        /^[\x20-\x7e]{0,16}$/.test(value) ||
                        gettext('Use up to 16 printable ASCII characters.'),
                    bind: { disabled: '{!isUSB}', hidden: '{!isUSB}' },
                },
                {
                    xtype: 'textfield',
                    name: 'usbSerial',
                    fieldLabel: gettext('Serial number'),
                    emptyText: gettext('Disk ID'),
                    validator: (value) =>
                        value === PVE.qemu.NVMe.decodeIdentity(me.drive.serial ?? '') ||
                        /^[\x20-\x7e]{0,20}$/.test(value) ||
                        gettext('Use up to 20 printable ASCII characters.'),
                    bind: { disabled: '{!isUSB}', hidden: '{!isUSB}' },
                },
            ],
            column2: [
                {
                    xtype: 'displayfield',
                    bind: { hidden: cardIdentityDisabled },
                    value: gettext(
                        'These fields override the corresponding bytes of the raw CID and recalculate its CRC. Blank fields keep the CID values. Shut down and start the VM to reattach the card with the new identity.',
                    ),
                },
                {
                    xtype: 'displayfield',
                    bind: { hidden: '{!isNVMe}' },
                    value: gettext(
                        'NVMe model and firmware overrides require QEMU support. Reconnecting a hotpluggable enclosure uses its saved identity. Direct NVMe and built-in dock controller identity changes require a cold restart.',
                    ),
                },
                {
                    xtype: 'displayfield',
                    bind: { hidden: '{!isUSB}' },
                    value: gettext(
                        'A blank serial number uses the disk ID. A disconnected USB disk uses its saved serial number when it reconnects.',
                    ),
                },
            ],
            getValues: () => ({}),
        };

        me.items = [
            {
                xtype: 'tabpanel',
                // Initialize field bindings before validation and submission,
                // even when their device options tab has not been opened.
                deferredRender: false,
                plain: true,
                bodyPadding: 10,
                border: 0,
                items: [
                    {
                        title: gettext('Disk'),
                        xtype: 'inputpanel',
                        reference: 'diskpanel',
                        column1,
                        column2,
                        advancedColumn1,
                        advancedColumn2,
                        showAdvanced: me.showAdvanced,
                        getValues: () => ({}),
                    },
                    identityPanel,
                    {
                        title: 'eMMC',
                        xtype: 'inputpanel',
                        reference: 'emmcPanel',
                        bind: { disabled: '{!isEMMC}' },
                        column1: [
                            {
                                xtype: 'textfield',
                                name: 'emmcCid',
                                fieldLabel: gettext('eMMC CID'),
                                emptyText: gettext('Default'),
                                value: '',
                                validator: (value) =>
                                    !value ||
                                    (value.length === 32 && /^[0-9a-fA-F]{32}$/.test(value)) ||
                                    gettext('Enter exactly 32 hexadecimal characters (16 bytes).'),
                                bind: { disabled: '{!isEMMC}' },
                            },
                            partitionSizeField(
                                'emmcBootSize',
                                gettext('Each boot partition (KiB)'),
                                32640,
                                emmcBootSize,
                            ),
                            partitionSizeField('emmcRpmbSize', gettext('RPMB size (KiB)'), 16384),
                            {
                                xtype: 'proxmoxKVComboBox',
                                name: 'emmcBoot',
                                fieldLabel: gettext('Boot partition'),
                                value: '0',
                                allowBlank: false,
                                comboItems: [
                                    ['0', gettext('Disabled')],
                                    ['1', 'BOOT1'],
                                    ['2', 'BOOT2'],
                                    ['7', gettext('User area')],
                                ],
                                validator: function () {
                                    const value = this.getValue();
                                    return needsPartition(
                                        value === '1' || value === '2',
                                        'emmcBootSize',
                                    );
                                },
                                bind: { disabled: '{!isEMMC}' },
                            },
                        ],
                        column2: [
                            {
                                xtype: 'proxmoxKVComboBox',
                                name: 'emmcPartition',
                                fieldLabel: gettext('Initial partition access'),
                                value: '0',
                                allowBlank: false,
                                comboItems: [
                                    ['0', gettext('User area')],
                                    ['1', 'BOOT1'],
                                    ['2', 'BOOT2'],
                                    ['3', 'RPMB'],
                                ],
                                validator: function () {
                                    const value = this.getValue();
                                    return needsPartition(
                                        value !== '0',
                                        value === '3' ? 'emmcRpmbSize' : 'emmcBootSize',
                                    );
                                },
                                bind: { disabled: '{!isEMMC}' },
                            },
                            {
                                xtype: 'proxmoxcheckbox',
                                name: 'emmcBootAck',
                                fieldLabel: gettext('Boot acknowledgement'),
                                value: false,
                                bind: { disabled: '{!isEMMC}' },
                            },
                            {
                                xtype: 'textfield',
                                name: 'emmcAuthKey',
                                inputType: 'password',
                                fieldLabel: gettext('RPMB authentication key'),
                                emptyText: gettext('Not preset'),
                                value: '',
                                validator: (value) => {
                                    if (!value) {
                                        return true;
                                    }
                                    return /^[0-9a-fA-F]{64}$/.test(value)
                                        ? needsPartition(true, 'emmcRpmbSize')
                                        : gettext(
                                              'Enter exactly 64 hexadecimal characters (32 bytes).',
                                          );
                                },
                                bind: { disabled: '{!isEMMC}' },
                            },
                        ],
                        columnB: [
                            {
                                xtype: 'displayfield',
                                value: gettext(
                                    'Leave CID empty to use the QEMU default. A custom CID requires QEMU support for emmc.cid and is preserved in VM backups. Shut down and start the VM to apply changes. Linux on SDHCI reports the last CID byte as 00 because the controller omits the CRC byte.',
                                ),
                            },
                            {
                                xtype: 'displayfield',
                                value: gettext(
                                    'Displaying the complete CID requires a QEMU SDHCI response mode that retains the CRC byte, plus sdhci.debug_quirks2=0x10000 in the guest Linux kernel command line followed by a guest reboot. The current QEMU package does not provide that mode; enabling the parameter alone misreads CID/CSD. The parameter affects all SDHCI controllers in the guest and overrides other quirks2 settings.',
                                ),
                            },
                            {
                                xtype: 'displayfield',
                                value: gettext(
                                    'Image layout: BOOT1 | BOOT2 | RPMB | user area. For new images, disk size specifies the user area; boot and RPMB sizes are added automatically. Existing and imported images must contain the complete layout; set partition sizes to match the image.',
                                ),
                            },
                            {
                                xtype: 'displayfield',
                                value: gettext(
                                    'The user area must be at least 2 MiB and at least as large as each boot partition. Up to 2 GiB it must be a power of two; above 2 GiB it must be a multiple of 512 bytes. The maximum user capacity is 2 TiB minus 512 bytes.',
                                ),
                            },
                            {
                                xtype: 'displayfield',
                                value: gettext(
                                    'Changing partition sizes reinterprets existing image data. Shut down the VM before changing devices, layouts or capacity. Firmware must support SD/MMC boot; the boot partition setting does not set BIOS/UEFI boot priority.',
                                ),
                            },
                            {
                                xtype: 'displayfield',
                                value: gettext(
                                    'A size of 0 disables RPMB. Guest-programmed RPMB keys and write counters are lost on cold restarts. A preset key is stored in the VM configuration and applied each start; it requires QEMU support for emmc.auth-key. With RPMB, use disk-only backups and offline migration; RAM snapshots, hibernation and live migration are unavailable.',
                                ),
                            },
                        ],
                        getValues: () => ({}),
                    },
                    PVE.qemu.SDCard.createPanel(),
                    nvmePanel,
                    { xtype: 'pveDiskHealth' },
                    ...(me.isCreate && !me.unused && !me.importDisk ? [{ xtype: 'pveDiskLayout' }] : []),
                    {
                        title: gettext('Bandwidth'),
                        xtype: 'inputpanel',
                        reference: 'bwpanel',
                        column1: bwColumn1,
                        column2: bwColumn2,
                        showAdvanced: me.showAdvanced,
                        getValues: () => ({}),
                    },
                ],
            },
        ];

        me.callParent();
        me.down('pveDiskHealth').attach(me);
        const identityTab = me.lookup('diskIdentityPanel').tab;
        me.getViewModel().bind(identityDisabled, (hidden) => identityTab.setHidden(hidden));
        me.updateThunderboltDocks();
        me.updateEMMCDiskSizeField();
        if (me.isCreate && !me.unused && !me.importDisk) {
            const layout = me.down('pveDiskLayout');
            const image = me.down('field[name=hdimage]');
            const updateLayout = () => {
                layout.setDisabled(!image.disabled);
                layout.tab.setHidden(!image.disabled);
                layout.refreshLayout();
            };
            layout.setNode(me.nodename);
            me.mon(image, 'enable', updateLayout);
            me.mon(image, 'disable', updateLayout);
            for (const name of ['controller', 'disksize', 'nvme-logical_block_size', 'nvme-zoned', 'nvme-ms']) {
                const field = me.down(`field[name=${name}]`);
                if (field) {
                    me.mon(field, 'change', updateLayout);
                }
            }
            updateLayout();
            me.mon(me.lookup('discard'), 'change', (_field, value) => {
                if (!me.settingDiscardDefault) {
                    me.discardUserValue = value;
                }
            });
            for (const name of ['hdstorage', 'diskformat', 'hdimage']) {
                const field = me.down(`field[name=${name}]`);
                me.mon(field, 'change', me.updateDiscardDefault, me);
            }
            me.mon(
                me.down('field[name=hdstorage]').getStore(),
                'load',
                me.updateDiscardDefault,
                me,
            );
            me.updateDiscardDefault();
        }
    },

    setAdvancedVisible: function (visible) {
        this.lookup('diskpanel').setAdvancedVisible(visible);
        this.lookup('bwpanel').setAdvancedVisible(visible);
    },
});

Ext.define('PVE.qemu.HDEdit', {
    extend: 'Proxmox.window.Edit',

    isAdd: true,

    backgroundDelay: 5,

    width: 600,
    bodyPadding: 0,

    importDisk: false,

    initComponent: function () {
        var me = this;

        var nodename = me.pveSelNode.data.node;
        if (!nodename) {
            throw 'no node name specified';
        }

        var unused = me.confid && me.confid.match(/^unused\d+$/);

        me.isCreate = me.confid ? unused : true;

        var ipanel = Ext.create('PVE.qemu.HDInputPanel', {
            confid: me.confid,
            nodename: nodename,
            unused: unused,
            isCreate: me.isCreate,
            importDisk: me.importDisk,
        });

        if (unused) {
            me.subject = gettext('Unused Disk');
        } else if (me.isCreate) {
            me.subject = gettext('Hard Disk');
        } else {
            me.subject = gettext('Hard Disk') + ' (' + me.confid + ')';
        }

        me.items = [ipanel];

        me.callParent();
        PVE.qemu.GroupPolicy.attach(me);
        /* 'data' is assigned an empty array in same file, and here we
         * use it like an object
         */
        me.load({
            success: function (response, options) {
                ipanel.setVMConfig(response.result.data);
                if (me.confid) {
                    let value = response.result.data[me.confid];
                    let drive = PVE.Parser.parseQemuDrive(me.confid, value);
                    if (!drive) {
                        Ext.Msg.alert(gettext('Error'), 'Unable to parse drive options');
                        me.close();
                        return;
                    }
                    ipanel.setDrive(drive);
                    me.isValid(); // trigger validation
                }
                if (me.boardPort !== undefined && ipanel.bussel) {
                    const bus = me.boardBus ?? 'sata';
                    ipanel.bussel.getComponent('controller').setValue(bus);
                    if (bus === 'sata') {
                        PVE.qemu.Board.refresh(ipanel.bussel, me.boardPort);
                    } else {
                        ipanel.lookup(bus === 'nvme' ? 'boardSlot' : 'usbPort').setValue(me.boardPort);
                    }
                }
            },
        });
    },
});

Ext.define('PVE.qemu.HDImportEdit', {
    extend: 'Proxmox.window.Edit',
    mixins: ['Proxmox.Mixin.CBind'],

    isAdd: true,
    isCreate: true,

    backgroundDelay: 5,

    width: 600,
    bodyPadding: 0,

    title: gettext('Import Hard Disk'),

    url: 'dummy', // will be set on vmid change

    cbindData: function () {
        let me = this;

        if (!me.nodename) {
            throw 'no nodename given';
        }

        if (!me.selection) {
            throw 'no image preselected';
        }

        return {
            nodename: me.nodename,
            selection: me.selection,
        };
    },

    controller: {
        xclass: 'Ext.app.ViewController',

        onVmidChange: function (_selector, value) {
            let me = this;
            let view = me.getView();
            const generation = (me.targetConfigGeneration || 0) + 1;
            me.targetConfigGeneration = generation;
            const isCurrent = () =>
                !view.destroyed && !view.destroying && me.targetConfigGeneration === generation;
            let ipanel = me.lookup('ipanel');
            ipanel.setDisabled(true);
            ipanel.setVisible(!!value);
            let validation = me.lookup('validationProxy');
            validation.setValue('');
            if (!value) {
                view.url = undefined;
                Proxmox.Utils.setErrorMask(ipanel, false);
                return;
            }
            view.url = `/api2/extjs/nodes/${view.nodename}/qemu/${value}/config`;
            Proxmox.Utils.setErrorMask(ipanel, true);

            Proxmox.Utils.API2Request({
                url: view.url,
                method: 'GET',
                success: function (response, opts) {
                    if (!isCurrent()) {
                        return;
                    }
                    ipanel.setVMConfig(response.result.data);

                    validation.setValue('ready');

                    ipanel.setDisabled(false);
                    Proxmox.Utils.setErrorMask(ipanel, false);
                },
                failure: function (response, _opts) {
                    if (!isCurrent()) {
                        return;
                    }
                    Proxmox.Utils.setErrorMask(ipanel, response.htmlStatus);
                },
            });
        },
    },

    items: [
        {
            xtype: 'vmComboSelector',
            padding: 10,
            allowBlank: false,
            fieldLabel: gettext('Target Guest'),
            submitValue: false,
            cbind: {}, // for nested cbinds
            store: {
                model: 'PVEResources',
                autoLoad: true,
                sorters: 'vmid',
                cbind: {}, // for nested cbinds
                filters: [
                    {
                        property: 'type',
                        value: 'qemu',
                    },
                    {
                        property: 'node',
                        cbind: {
                            value: '{nodename}',
                        },
                    },
                ],
            },
            listeners: {
                change: 'onVmidChange',
            },
        },
        {
            // used to prevent submitting while vm config is being loaded or that returns an error
            xtype: 'textfield',
            reference: 'validationProxy',
            submitValue: false,
            hidden: true,
            allowBlank: false,
        },
        {
            xtype: 'pveQemuHDInputPanel',
            reference: 'ipanel',
            hidden: true,
            disabled: true,
            isCreate: true,
            importDisk: true,
            cbind: {
                importSelection: '{selection}',
                nodename: '{nodename}',
            },
        },
    ],
});
