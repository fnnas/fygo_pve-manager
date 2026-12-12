Ext.define('PVE.qemu.Thunderbolt', {
    singleton: true,

    models: [
        ['usb4-generic', gettext('Generic USB4')],
        ['intel-adl', 'Intel Alder Lake USB4'],
        ['asm4242', 'ASMedia ASM4242'],
        ['amd', 'AMD USB4'],
        ['tb3-alpine-ridge', 'Intel Alpine Ridge'],
        ['tb3-titan-ridge', 'Intel Titan Ridge'],
        ['tb3-ice-lake', 'Intel Ice Lake'],
    ],

    modelDetails: {
        'usb4-generic': {
            pciId: '1b36:00f4',
            bridgeId: '8086:15ea',
            compatibilityBridge: true,
            description: gettext(
                'Recommended default. Two virtual ports.\nConnects docks and multiple NVMe data disks, with dock cascading support.',
            ),
        },
        'intel-adl': {
            pciId: '1b36:00f4',
            bridgeId: '8086:466e / 8086:463f',
            description: gettext(
                'Two virtual ports.\nEmulates the Alder Lake-P integrated USB4 router and selected register behavior.\nExposes the generic QEMU USB4 device identity.',
            ),
        },
        asm4242: {
            pciId: '1b21:2425',
            bridgeId: '8086:15ea',
            compatibilityBridge: true,
            description: gettext(
                'Two virtual ports.\nPresents the ASM4242 device identity to test guest driver detection.',
            ),
        },
        amd: {
            pciId: '1b36:00f4',
            bridgeId: '1022:14cd',
            description: gettext(
                'Two virtual ports.\nEmulates an AMD USB4 router identity and uses the generic QEMU USB4 PCI device ID.',
            ),
        },
        'tb3-alpine-ridge': {
            pciId: '8086:15bf',
            bridgeId: '8086:15c0',
            description: gettext(
                'Single-port Thunderbolt 3 controller emulating the low-power JHL6240.\nConnects one dock for testing early Thunderbolt 3 device detection.',
            ),
        },
        'tb3-titan-ridge': {
            pciId: '8086:15eb',
            bridgeId: '8086:15ea',
            description: gettext(
                'Dual-port Thunderbolt 3 controller emulating the JHL7540.\nConnects two docks for testing Titan Ridge firmware connection management.',
            ),
        },
        'tb3-ice-lake': {
            pciId: '8086:8a17',
            bridgeId: '8086:8a1d / 8086:8a1f',
            description: gettext(
                'Dual-port Thunderbolt 3 controller emulating the integrated Ice Lake controller.\nConnects two docks for testing integrated controller detection.',
            ),
        },
    },

    supportsDownstream: function (config, id) {
        const seen = new Set();
        while (/^tbdock\d+$/.test(id) && config[id] && !seen.has(id)) {
            seen.add(id);
            const dock = PVE.Parser.parsePropertyString(config[id]);
            id = dock.parent || dock.host;
        }
        if (!id) {
            // An unbound dock can reserve ports before a controller is selected.
            return true;
        }
        const model = PVE.Parser.parsePropertyString(config[id], 'model').model;
        return model && !model.startsWith('tb3-');
    },

    availablePorts: function (config, confid, docksOnly = false) {
        const occupied = new Set();
        const docks = {};
        Object.entries(config).forEach(([key, value]) => {
            if (/^tbpeer\d+$/.test(key) && value && key !== confid) {
                const peer = PVE.Parser.parsePropertyString(value);
                occupied.add(peer.host + ':' + peer.port);
            } else if (/^tbdock\d+$/.test(key) && value) {
                const dock = PVE.Parser.parsePropertyString(value);
                docks[key] = dock;
                if (key !== confid) {
                    occupied.add((dock.parent || dock.host) + ':' + dock.port);
                }
            } else if (/^nvme\d+$/.test(key) && key !== confid && value) {
                const drive = PVE.Parser.parseQemuDrive(key, value);
                if (drive?.['nvme-dock-port']) {
                    occupied.add(drive['nvme-dock'] + ':' + drive['nvme-dock-port']);
                }
            }
        });
        const isDescendant = (key) => {
            const visited = new Set();
            for (let parent = key; parent && !visited.has(parent); parent = docks[parent]?.parent) {
                if (parent === confid) {
                    return true;
                }
                visited.add(parent);
            }
            return false;
        };
        const usedAsParent = new Set(
            Object.entries(docks)
                .filter(([key]) => key !== confid)
                .map(([, dock]) => dock.parent),
        );
        const canChain = (key) =>
            !docks[key].parent && !usedAsParent.has(key) && !usedAsParent.has(confid);
        return Object.keys(config)
            .filter(
                (key) =>
                    (docks[key] && !isDescendant(key) && (docksOnly || canChain(key))) ||
                    (!docksOnly && /^thunderbolt[01]$/.test(key) && config[key]),
            )
            .sort()
            .flatMap((key) => {
                const isDock = !!docks[key];
                const model = isDock
                    ? undefined
                    : PVE.Parser.parsePropertyString(config[key], 'model').model;
                const ports = isDock
                    ? PVE.qemu.Thunderbolt.supportsDownstream(config, key)
                        ? [1, 2, 3]
                        : []
                    : model === 'tb3-alpine-ridge'
                      ? [1]
                      : [1, 2];
                return ports
                    .map((port) => key + ':' + port)
                    .filter((key) => !occupied.has(key))
                    .map((id) => [id, key + ' · ' + gettext('Port') + ' ' + id.slice(-1)]);
            });
    },
});

Ext.define('PVE.qemu.ThunderboltEdit', {
    extend: 'Proxmox.window.Edit',

    dock: false,

    initComponent: function () {
        const me = this;
        const isDock = me.dock || /^tbdock/.test(me.confid ?? '');
        const subject = isDock ? gettext('Thunderbolt Dock') : gettext('Thunderbolt Controller');
        const prefix = isDock ? 'tbdock' : 'thunderbolt';
        me.isCreate = !me.confid;
        me.subject = subject;
        const panel = Ext.create('Proxmox.panel.InputPanel', {
            onGetValues: function (values) {
                if (!me.confid) {
                    return {};
                }
                if (!isDock) {
                    return { [me.confid]: values.model };
                }
                if (!values.connection || values.connection === 'unbound') {
                    return { [me.confid]: 'disconnected=1' };
                }
                const [host, port] = values.connection.split(':');
                const target = /^tbdock/.test(host) ? 'parent' : 'host';
                const dock = { [target]: host, port };
                if (values.disconnected) {
                    dock.disconnected = 1;
                }
                return { [me.confid]: PVE.Parser.printPropertyString(dock) };
            },
            items: [
                {
                    xtype: 'proxmoxKVComboBox',
                    name: isDock ? 'connection' : 'model',
                    fieldLabel: isDock ? gettext('Upstream port') : gettext('Controller model'),
                    comboItems: isDock
                        ? [['unbound', gettext('No upstream connection')]]
                        : PVE.qemu.Thunderbolt.models,
                    allowBlank: false,
                    value: isDock ? 'unbound' : 'usb4-generic',
                },
                ...(isDock
                    ? [
                          {
                              xtype: 'proxmoxcheckbox',
                              name: 'disconnected',
                              fieldLabel: gettext('Disconnect'),
                              autoEl: {
                                  tag: 'div',
                                  'data-qtip': gettext(
                                      'Reserve the upstream port. Unmount disks in this dock and its downstream devices before disconnecting.',
                                  ),
                              },
                          },
                      ]
                    : [
                          {
                              xtype: 'displayfield',
                              itemId: 'modelDescription',
                              userCls: 'pmx-hint',
                              htmlEncode: true,
                              fieldStyle:
                                  'white-space: pre-line; overflow-wrap: anywhere; line-height: 1.5;',
                          },
                      ]),
            ],
        });
        me.items = [panel];
        me.callParent();
        const field = panel.down('proxmoxKVComboBox');
        if (!isDock) {
            const description = panel.down('#modelDescription');
            const updateDescription = (model) => {
                const details = PVE.qemu.Thunderbolt.modelDetails[model];
                if (!details) {
                    description.setValue('');
                    return;
                }
                const idLine = Ext.String.format(gettext('Controller PCI ID ({0})'), details.pciId);
                const bridgeLabel = details.compatibilityBridge
                    ? gettext('PCIe bridge ID (Titan Ridge compatibility) {0}')
                    : gettext('PCIe bridge ID ({0})');
                const bridgeLine = Ext.String.format(bridgeLabel, details.bridgeId);
                description.setValue([details.description, idLine, bridgeLine].join('\n'));
            };
            me.mon(field, 'change', (_field, model) => updateDescription(model));
            updateDescription(field.getValue());
        } else {
            const disconnect = panel.down('field[name=disconnected]');
            me.mon(field, 'change', (_field, connection) =>
                disconnect.setDisabled(connection === 'unbound'),
            );
        }
        me.load({
            success: ({ result }) => {
                const config = result.data;
                if (me.isCreate) {
                    const limit = isDock ? 4 : 2;
                    for (let i = 0; i < limit; i++) {
                        if (!config[prefix + i]) {
                            me.confid = prefix + i;
                            break;
                        }
                    }
                    if (!me.confid) {
                        me.close();
                        Ext.Msg.alert(gettext('Error'), gettext('No free device slot'));
                        return;
                    }
                }
                if (isDock) {
                    const choices = PVE.qemu.Thunderbolt.availablePorts(config, me.confid);
                    const value = PVE.Parser.parsePropertyString(config[me.confid]);
                    const upstream = value.parent || value.host;
                    const saved = upstream ? upstream + ':' + value.port : 'unbound';
                    if (upstream && !choices.some(([key]) => key === saved)) {
                        choices.push([saved, saved + ' · ' + gettext('Configured port')]);
                    }
                    field.setComboItems([['unbound', gettext('No upstream connection')], ...choices]);
                    const connection = me.isCreate ? (choices[0]?.[0] ?? 'unbound') : saved;
                    field.setValue(connection);
                    const disconnect = panel.down('field[name=disconnected]');
                    disconnect.setDisabled(connection === 'unbound');
                    disconnect.setValue(!!upstream && PVE.Parser.parseBoolean(value.disconnected));
                } else {
                    const value = PVE.Parser.parsePropertyString(config[me.confid], 'model');
                    field.setValue(value.model ?? 'usb4-generic');
                }
            },
        });
    },
});
