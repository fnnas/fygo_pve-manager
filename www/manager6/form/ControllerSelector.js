Ext.define('PVE.form.ControllerSelector', {
    extend: 'Ext.form.FieldContainer',
    alias: 'widget.pveControllerSelector',

    withVirtIO: true,
    withNVMe: true,
    withUSB: true,
    withEMMC: true,
    withSDCard: true,
    withUnused: false,

    vmconfig: {}, // used to check for existing devices

    nodename: undefined,

    setNodename: function (nodename) {
        let me = this;
        me.nodename = nodename;
    },

    setToFree: function (controllers, busField, deviceIDField) {
        let me = this;
        let freeId = PVE.Utils.nextFreeDisk(controllers, me.vmconfig);

        if (freeId !== undefined) {
            busField?.setValue(freeId.controller);
            deviceIDField.setValue(freeId.id);
        }
    },

    filterListByArchitecture: function (clist, arch) {
        let allowedList = PVE.form.BusTypeSelector.prototype.allowedValuesPerCategory[arch];
        if (!allowedList) {
            return clist;
        }
        return clist.filter((controller) => allowedList.indexOf(controller) !== -1);
    },

    updateVMConfig: function (vmconfig) {
        let me = this;
        me.vmconfig = { ...vmconfig, nodename: me.nodename ?? vmconfig?.nodename };

        const arch = PVE.qemu.Architecture.getGuestArchitecture(vmconfig.arch, me.nodename);
        me.down('field[name=controller]').setCategory(arch);
        PVE.qemu.Board.refresh(me, me.getComponent('deviceid').getValue());
        me.down('field[name=deviceid]').validate();
    },

    setVMConfig: function (vmconfig, autoSelect) {
        let me = this;

        me.vmconfig = { ...vmconfig, nodename: me.nodename ?? vmconfig?.nodename };

        let bussel = me.down('field[name=controller]');
        let deviceid = me.down('field[name=deviceid]');

        let clist;
        let arch = PVE.qemu.Architecture.getGuestArchitecture(vmconfig.arch, me.nodename);
        bussel.setCategory(arch);
        if (autoSelect === 'cdrom') {
            let [controller, id] = PVE.qemu.Architecture.defaultCDDrive[arch];
            const available = controller !== 'sata' || PVE.qemu.Board.sata(me.vmconfig).some(
                (port) => port.index === id && !port.drive,
            );
            if (available && !Ext.isDefined(me.vmconfig[`${controller}${id}`])) {
                bussel.setValue(controller);
                deviceid.setValue(id);
                PVE.qemu.Board.refresh(me, id);
                return;
            }
            clist = arch === 'x86_64' ? ['sata', 'ide', 'scsi'] : ['ide', 'scsi', 'sata'];
        } else {
            // in most cases we want to add a disk to the same controller we previously used
            clist = PVE.Utils.sortByPreviousUsage(me.vmconfig, me.nodename);
        }

        clist = me.filterListByArchitecture(clist, arch);

        me.setToFree(clist, bussel, deviceid);

        PVE.qemu.Board.refresh(me, deviceid.getValue());
        deviceid.validate();
    },

    getConfId: function () {
        let me = this;
        let controller = me.getComponent('controller').getValue() || 'ide';
        let id = me.getComponent('deviceid').getValue() || 0;

        return `${controller}${id}`;
    },

    initComponent: function () {
        let me = this;

        Ext.apply(me, {
            fieldLabel: gettext('Bus/Device'),
            layout: 'hbox',
            defaults: {
                hideLabel: true,
            },
            items: [
                {
                    xtype: 'pveBusSelector',
                    name: 'controller',
                    itemId: 'controller',
                    value: PVE.qemu.OSDefaults.getDefaults().busType,
                    withVirtIO: me.withVirtIO,
                    withNVMe: me.withNVMe,
                    withUSB: me.withUSB,
                    withEMMC: me.withEMMC,
                    withSDCard: me.withSDCard,
                    withUnused: me.withUnused,
                    allowBlank: false,
                    flex: 2,
                    listeners: {
                        change: function (t, value) {
                            if (!value) {
                                return;
                            }
                            let field = me.down('field[name=deviceid]');
                            me.setToFree([value], undefined, field);
                            field.setMaxValue(PVE.Utils.diskControllerMaxIDs[value] - 1);
                            PVE.qemu.Board.refresh(me, field.getValue());
                            field.validate();
                        },
                    },
                },
                {
                    xtype: 'proxmoxintegerfield',
                    name: 'deviceid',
                    itemId: 'deviceid',
                    minValue: 0,
                    maxValue: PVE.Utils.diskControllerMaxIDs.ide - 1,
                    value: '0',
                    flex: 1,
                    allowBlank: false,
                    validator: function (value) {
                        if (!me.rendered) {
                            return undefined;
                        }
                        let controller = me.down('field[name=controller]').getValue();
                        if (controller === 'ide' && PVE.qemu.Board.profile(me.vmconfig)?.base === 'q35' &&
                            !PVE.qemu.Board.sata(me.vmconfig).some((port) => !port.drive)) {
                            return gettext('No free SATA port');
                        }
                        if (controller === 'sata' && !PVE.qemu.Board.sata({ ...me.vmconfig, nodename: me.nodename ?? me.vmconfig.nodename }).some(
                            (port) => port.index === Number(value) && !port.drive,
                        )) {
                            return gettext('No free SATA port');
                        }
                        let confid = controller + value;
                        if (Ext.isDefined(me.vmconfig[confid])) {
                            return 'This device is already in use.';
                        }
                        return true;
                    },
                },
                ...['physical', 'port'].map((itemId) => ({
                    xtype: 'proxmoxKVComboBox',
                    itemId,
                    flex: 3,
                    hidden: true,
                    disabled: true,
                    allowBlank: false,
                    submitValue: false,
                    comboItems: [],
                    matchFieldWidth: false,
                    listeners: {
                        change(field, value) {
                            if (me.updatingBoard || Ext.isEmpty(value)) {
                                return;
                            }
                            if (itemId === 'physical') {
                                PVE.qemu.Board.refresh(me, undefined, value);
                            } else {
                                me.getComponent('deviceid').setValue(Number(value));
                            }
                        },
                    },
                })),
            ],
        });

        me.callParent();
        PVE.qemu.Board.load(me.nodename, () => {
            if (!me.destroyed) {
                PVE.qemu.Board.refresh(me, me.getComponent('deviceid').getValue());
            }
        });

        if (me.selectFree) {
            me.setVMConfig(me.vmconfig);
        }
    },
});
