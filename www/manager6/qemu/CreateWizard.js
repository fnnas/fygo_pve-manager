Ext.define('PVE.qemu.CreateWizard', {
    extend: 'PVE.window.Wizard',
    alias: 'widget.pveQemuCreateWizard',
    mixins: ['Proxmox.Mixin.CBind'],

    viewModel: {
        data: {
            nodename: '',
            current: {
                scsihw: '',
                architecture: '',
                boardEnabled: false,
                boardId: '',
            },
        },
        formulas: {
            cgroupMode: function (get) {
                const nodeInfo = PVE.data.ResourceStore.getNodes().find(
                    (node) => node.node === get('nodename'),
                );
                return nodeInfo ? nodeInfo['cgroup-mode'] : 2;
            },
        },
    },

    cbindData: {
        nodename: undefined,
    },

    subject: gettext('Virtual Machine'),

    // Put the install ISO before the optional driver ISO, after the first disk.
    calculateBootOrder: function (values) {
        let disk;
        let cdroms = [];
        PVE.Utils.forEachBus(['ide', 'scsi', 'virtio', 'sata', 'nvme', 'usbdisk'], (type, id) => {
            let confId = type + id;
            if (!values[confId]) {
                return;
            }
            if (values[confId].match(/media=cdrom/)) {
                cdroms.push(confId);
            } else {
                disk ??= confId;
            }
        });
        if (cdroms.length < 2) {
            return undefined;
        }

        let installCD = this.getViewModel().get('current.isoConfig');
        let order = [];
        if (disk) {
            order.push(disk);
        }
        order.push(...cdroms.filter((id) => id === installCD));
        order.push(...cdroms.filter((id) => id !== installCD));
        if (values.net0) {
            order.push('net0');
        }
        return `order=${order.join(';')}`;
    },

    setArchitecture: function () {
        let me = this;
        let vm = me.getViewModel();

        let nodename = me.lookup('nodenameSelector').getValue();
        if (!nodename) {
            // we can't set an architecture if we don't have a nodename
            return;
        }
        let arch = me.lookup('archSelector').getValue();
        if (arch === '__default__') {
            arch = undefined;
        }
        arch = PVE.qemu.Architecture.getGuestArchitecture(arch, nodename);
        vm.set('current.architecture', arch);
    },

    referenceHolder: true,

    items: [
        {
            xtype: 'inputpanel',
            title: gettext('General'),
            onlineHelp: 'qm_general_settings',
            column1: [
                {
                    xtype: 'pveNodeSelector',
                    name: 'nodename',
                    reference: 'nodenameSelector',
                    cbind: {
                        selectCurNode: '{!nodename}',
                        preferredValue: '{nodename}',
                    },
                    bind: {
                        value: '{nodename}',
                    },
                    fieldLabel: gettext('Node'),
                    allowBlank: false,
                    onlineValidator: true,
                    listeners: {
                        change: function () {
                            this.up('window').setArchitecture();
                        },
                    },
                },
                {
                    xtype: 'pveGuestIDSelector',
                    name: 'vmid',
                    guestType: 'qemu',
                    value: '',
                    loadNextFreeID: true,
                    validateExists: false,
                },
                {
                    xtype: 'textfield',
                    name: 'name',
                    vtype: 'DnsName',
                    value: '',
                    fieldLabel: gettext('Name'),
                    allowBlank: true,
                },
                {
                    xtype: 'proxmoxcheckbox',
                    name: 'ha-managed',
                    // only submit value of checkbox if checked
                    uncheckedValue: undefined,
                    fieldLabel: gettext('Add to HA'),
                },
            ],
            column2: [
                {
                    xtype: 'pvePoolSelector',
                    fieldLabel: gettext('Resource Pool'),
                    name: 'pool',
                    value: '',
                    allowBlank: true,
                },
            ],
            advancedColumn1: [
                {
                    xtype: 'proxmoxcheckbox',
                    name: 'onboot',
                    uncheckedValue: 0,
                    defaultValue: 0,
                    deleteDefaultValue: true,
                    fieldLabel: gettext('Start at boot'),
                },
            ],
            advancedColumn2: [
                {
                    xtype: 'textfield',
                    name: 'order',
                    defaultValue: '',
                    emptyText: 'any',
                    labelWidth: 120,
                    fieldLabel: gettext('Start/Shutdown order'),
                },
                {
                    xtype: 'textfield',
                    name: 'up',
                    defaultValue: '',
                    emptyText: 'default',
                    labelWidth: 120,
                    fieldLabel: gettext('Startup delay'),
                },
                {
                    xtype: 'textfield',
                    name: 'down',
                    defaultValue: '',
                    emptyText: 'default',
                    labelWidth: 120,
                    fieldLabel: gettext('Shutdown timeout'),
                },
            ],

            advancedColumnB: [
                {
                    xtype: 'proxmoxKVComboBox',
                    name: 'arch',
                    value: '__default__',
                    reference: 'archSelector',
                    fieldLabel: gettext('vCPU Architecture'),
                    labelWidth: 120,
                    comboItems: PVE.qemu.Architecture.selection,
                    listeners: {
                        change: function () {
                            this.up('window').setArchitecture();
                        },
                    },
                },
                {
                    xtype: 'pveTagFieldSet',
                    name: 'tags',
                    maxHeight: 150,
                },
            ],

            onGetValues: function (values) {
                ['name', 'pool', 'onboot', 'agent'].forEach(function (field) {
                    if (!values[field]) {
                        delete values[field];
                    }
                });

                var res = PVE.Parser.printStartup({
                    order: values.order,
                    up: values.up,
                    down: values.down,
                });

                if (res) {
                    values.startup = res;
                }

                delete values.order;
                delete values.up;
                delete values.down;

                return values;
            },
        },
        {
            xtype: 'pveQemuOSPanel',
            title: gettext('OS'),
            bind: {
                arch: '{current.architecture}',
                board: '{current.boardEnabled ? current.boardId : null}',
                boardNode: '{nodename}',
            },
        },
        {
            xtype: 'pveQemuSystemPanel',
            title: gettext('System'),
            isCreate: true,
            insideWizard: true,
        },
        {
            xtype: 'pveMultiHDPanel',
            bind: {
                nodename: '{nodename}',
            },
            title: gettext('Disks'),
        },
        {
            xtype: 'pveQemuProcessorPanel',
            insideWizard: true,
            title: gettext('CPU'),
            bind: {
                arch: '{current.architecture}',
                customBoard: '{current.boardEnabled}',
            },
        },
        {
            xtype: 'pveQemuMemoryPanel',
            insideWizard: true,
            title: gettext('Memory'),
        },
        {
            xtype: 'pveQemuNetworkInputPanel',
            bind: {
                nodename: '{nodename}',
            },
            title: gettext('Network'),
            insideWizard: true,
        },
        {
            title: gettext('Confirm'),
            layout: 'fit',
            items: [
                {
                    xtype: 'grid',
                    store: {
                        model: 'KeyValue',
                        sorters: [
                            {
                                property: 'key',
                                direction: 'ASC',
                            },
                        ],
                    },
                    columns: [
                        { header: gettext('Key'), width: 150, dataIndex: 'key' },
                        {
                            header: gettext('Value'),
                            flex: 1,
                            dataIndex: 'value',
                            renderer: Ext.htmlEncode,
                        },
                    ],
                },
            ],
            dockedItems: [
                {
                    xtype: 'proxmoxcheckbox',
                    name: 'start',
                    dock: 'bottom',
                    margin: '5 0 0 0',
                    boxLabel: gettext('Start after created'),
                },
            ],
            listeners: {
                show: function (panel) {
                    let wizard = this.up('window');
                    var kv = wizard.getValues();
                    var data = [];

                    let boot = wizard.calculateBootOrder(kv);
                    if (boot) {
                        kv.boot = boot;
                    }

                    if (
                        kv.arch &&
                        !PVE.qemu.Architecture.isHostArchitecture(kv.arch, kv.nodename)
                    ) {
                        kv.kvm = 0;
                    }

                    Ext.Object.each(kv, function (key, value) {
                        if (key === 'delete') {
                            // ignore
                            return;
                        }
                        if (PVE.Utils.bus_match.test(key) && typeof value === 'string') {
                            value = PVE.qemu.DiskLayout.summarize(value);
                        }
                        data.push({ key: key, value: value });
                    });

                    var summarystore = panel.down('grid').getStore();
                    summarystore.suspendEvents();
                    summarystore.removeAll();
                    summarystore.add(data);
                    summarystore.sort();
                    summarystore.resumeEvents();
                    summarystore.fireEvent('refresh');
                },
            },
            onSubmit: function () {
                var wizard = this.up('window');
                var kv = wizard.getValues();
                delete kv.delete;

                var nodename = kv.nodename;
                delete kv.nodename;

                let boot = wizard.calculateBootOrder(kv);
                if (boot) {
                    kv.boot = boot;
                }

                if (kv.arch && !PVE.qemu.Architecture.isHostArchitecture(kv.arch, nodename)) {
                    kv.kvm = 0;
                }

                Proxmox.Utils.API2Request({
                    url: '/nodes/' + nodename + '/qemu',
                    waitMsgTarget: wizard,
                    method: 'POST',
                    params: kv,
                    success: function (response) {
                        wizard.close();
                    },
                    failure: function (response, opts) {
                        Ext.Msg.alert(gettext('Error'), response.htmlStatus);
                    },
                });
            },
        },
    ],
});
