Ext.define('PVE.qemu.ThunderboltPeerEdit', {
    extend: 'Proxmox.window.Edit',
    subject: gettext('Thunderbolt Bridge'),

    statics: {
        renderPeer: function (value) {
            if (!value) {
                return '';
            }
            const p = PVE.Parser.parsePropertyString(value);
            const status = PVE.Parser.parseBoolean(p.disconnected)
                ? ' (' + gettext('Disconnected') + ')'
                : '';
            if (p.bridge) {
                return Ext.htmlEncode(`${p.host}:${p.port} ↔ ${p.bridge}${status}`);
            }
            return Ext.htmlEncode(
                `${p.host}:${p.port} ↔ VM ${p.vmid} · ${p['remote-host']}:${p['remote-port']}${status}`,
            );
        },

        request: function (url, params) {
            return new Promise((resolve, reject) => {
                Proxmox.Utils.API2Request({
                    url,
                    method: params ? 'PUT' : 'GET',
                    params,
                    success: (response) => resolve(response.result.data),
                    failure: (response) => reject(new Error(response.htmlStatus)),
                });
            });
        },

        removePair: async function (node, vmid, key, value) {
            const api = PVE.qemu.ThunderboltPeerEdit;
            const base = `/nodes/${node}/qemu`;
            const localURL = `${base}/${vmid}/config`;
            const local = await api.request(localURL);
            if (!value || local[key] !== value) {
                throw new Error(gettext('Check the peer configuration'));
            }
            const p = PVE.Parser.parsePropertyString(value);
            if (p.bridge) {
                await api.request(localURL, { delete: key, digest: local.digest });
                return;
            }
            const remoteURL = `${base}/${p.vmid}/config`;
            let remote;
            try {
                remote = await api.request(remoteURL);
            } catch (error) {
                await api.request(localURL, { delete: key, digest: local.digest });
                throw new Error(gettext('Check the peer configuration') + ': ' + error.message);
            }
            const match = Object.keys(remote).find((id) => {
                if (!/^tbpeer[0-3]$/.test(id)) {
                    return false;
                }
                const other = PVE.Parser.parsePropertyString(remote[id]);
                return other.vmid === String(vmid) && other.host === p['remote-host'] &&
                    other.port === p['remote-port'] && other['remote-host'] === p.host &&
                    other['remote-port'] === p.port;
            });
            await api.request(localURL, { delete: key, digest: local.digest });
            if (match) {
                await api.request(remoteURL, { delete: match, digest: remote.digest });
            }
        },

        freeSlot: function (config) {
            for (let i = 0; i < PVE.Utils.hardware_counts.tbpeer; i++) {
                if (!config['tbpeer' + i]) {
                    return 'tbpeer' + i;
                }
            }
            throw new Error(gettext('No free device slot'));
        },

        ports: function (config) {
            return PVE.qemu.Thunderbolt.availablePorts(config).filter(([id]) =>
                /^thunderbolt[01]:/.test(id),
            );
        },

        endpoint: function (local, vmid, remote, disconnected) {
            const [host, port] = local.split(':');
            const [other, target] = remote.split(':');
            const peer = { host, port, vmid, 'remote-host': other, 'remote-port': target };
            if (disconnected) {
                peer.disconnected = 1;
            }
            return PVE.Parser.printPropertyString(peer);
        },
    },

    submit: async function () {
        const me = this;
        const api = PVE.qemu.ThunderboltPeerEdit;
        const { vmid } = me.pveSelNode.data;
        const local = me.localPort.getValue();
        const remote = me.remotePort.getValue();
        const other = me.otherVM.getValue();
        const bridged = me.mode.getValue() === 'bridge';
        const bridge = me.bridge.getValue();
        if (!local || me.saving || (bridged ? !bridge : !remote || !other)) {
            return;
        }
        me.saving = true;
        me.setLoading(true);
        const [host, port] = local.split(':');
        const disconnected = me.disconnect.getValue();
        const value = bridged
            ? PVE.Parser.printPropertyString({ host, port, bridge, ...(disconnected ? { disconnected: 1 } : {}) })
            : api.endpoint(local, other, remote, disconnected);
        const peerURL = `${me.base}/${other}/config`;
        let added;
        try {
            if (me.isCreate && !bridged) {
                const key = api.freeSlot(me.remoteConfig);
                const peer = api.endpoint(remote, vmid, local, false);
                await api.request(peerURL, { [key]: peer, digest: me.remoteConfig.digest });
                added = { key, peer };
            }
            await api.request(me.url, { [me.confid]: value, digest: me.localConfig.digest });
            me.close();
        } catch (error) {
            let message = error.message;
            if (added) {
                try {
                    const current = await api.request(peerURL);
                    const normalize = (v) => PVE.Parser.printPropertyString(PVE.Parser.parsePropertyString(v));
                    if (current[added.key] && normalize(current[added.key]) === normalize(added.peer)) {
                        await api.request(peerURL, { delete: added.key, digest: current.digest });
                    }
                } catch (cleanupError) {
                    message += ' · ' + gettext('Check the peer configuration') + ': ' + cleanupError.message;
                }
            }
            Ext.Msg.alert(gettext('Error'), Ext.htmlEncode(message));
        } finally {
            me.saving = false;
            if (!me.destroyed) {
                me.setLoading(false);
            }
        }
    },

    initComponent: function () {
        const me = this;
        const api = PVE.qemu.ThunderboltPeerEdit;
        const { node, vmid } = me.pveSelNode.data;
        me.base = `/nodes/${node}/qemu`;
        me.isCreate = !me.confid;
        const combo = (name, fieldLabel) => Ext.create('Proxmox.form.KVComboBox', {
            name, fieldLabel, comboItems: [], allowBlank: false, readOnly: !me.isCreate,
        });
        me.localPort = combo('local', gettext('Local port'));
        me.otherVM = combo('other', gettext('Peer VM'));
        me.remotePort = combo('remote', gettext('Peer port'));
        me.disconnect = Ext.create('Proxmox.form.Checkbox', {
            name: 'disconnected', fieldLabel: gettext('Disconnect'),
        });
        me.mode = combo('mode', gettext('Connection type'));
        me.mode.setComboItems([['vm', gettext('Peer VM')], ['bridge', gettext('Host bridge')]]);
        me.mode.setValue('vm');
        me.bridge = Ext.create('PVE.form.BridgeSelector', {
            name: 'bridge', fieldLabel: gettext('Host bridge'), nodename: node,
            autoSelect: false, allowBlank: false, hidden: true, disabled: true,
        });
        const hint = Ext.create('Ext.form.field.Display', {
            hidden: true,
            value: gettext('For Internet access, enable DHCP or configure an address, gateway and DNS on the guest Thunderbolt interface.'),
        });
        me.mon(me.mode, 'change', (_field, mode) => {
            hint.setVisible(mode === 'bridge');
            for (const field of [me.otherVM, me.remotePort, me.bridge]) {
                const visible = (field === me.bridge) === (mode === 'bridge');
                field.setVisible(visible);
                field.setDisabled(!visible);
            }
        });
        me.items = [me.localPort, me.mode, me.otherVM, me.remotePort, me.bridge, hint, me.disconnect];
        me.callParent();
        if (me.isCreate) {
            me.mon(me.otherVM, 'change', async (_field, id) => {
                me.remotePort.clearValue();
                me.remotePort.setComboItems([]);
                me.remoteConfig = undefined;
                const generation = Ext.id();
                me.generation = generation;
                if (!id) {
                    return;
                }
                try {
                    const config = await api.request(`${me.base}/${id}/config`);
                    if (me.destroyed || me.generation !== generation) {
                        return;
                    }
                    const ports = api.ports(config);
                    me.remoteConfig = config;
                    me.remotePort.setComboItems(ports);
                    if (ports.length) {
                        me.remotePort.setValue(ports[0][0]);
                    } else {
                        me.remotePort.markInvalid(gettext('No free USB4 port'));
                    }
                } catch (error) {
                    if (!me.destroyed && me.generation === generation) {
                        me.remotePort.markInvalid(Ext.htmlEncode(error.message));
                    }
                }
            });
        }
        me.load({
            success: async ({ result }) => {
                const config = result.data;
                me.localConfig = config;
                if (!me.isCreate) {
                    const p = PVE.Parser.parsePropertyString(config[me.confid]);
                    if (p.bridge) {
                        me.mode.setValue('bridge');
                        me.bridge.setValue(p.bridge);
                    }
                    for (const [field, value] of [
                        [me.localPort, `${p.host}:${p.port}`],
                        [me.otherVM, p.vmid],
                        [me.remotePort, `${p['remote-host']}:${p['remote-port']}`],
                    ]) {
                        if (p.bridge && field !== me.localPort) {
                            continue;
                        }
                        field.setComboItems([[value, value]]);
                        field.setValue(value);
                    }
                    me.disconnect.setValue(PVE.Parser.parseBoolean(p.disconnected));
                    return;
                }
                try {
                    me.confid = api.freeSlot(config);
                    const ports = api.ports(config);
                    if (!ports.length) {
                        throw new Error(gettext('No free USB4 port'));
                    }
                    me.localPort.setComboItems(ports);
                    me.localPort.setValue(ports[0][0]);
                    const vms = await api.request(me.base);
                    if (!me.destroyed) {
                        me.otherVM.setComboItems(vms.filter((v) => Number(v.vmid) !== Number(vmid) && !v.template)
                            .map((v) => [String(v.vmid), `${v.vmid} · ${v.name || ''}`]));
                    }
                } catch (error) {
                    if (!me.destroyed) {
                        me.close();
                        Ext.Msg.alert(gettext('Error'), Ext.htmlEncode(error.message));
                    }
                }
            },
        });
    },
});
