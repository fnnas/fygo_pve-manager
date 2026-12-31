Ext.define('PVE.qemu.ThunderboltPeerEdit', {
    extend: 'Proxmox.window.Edit',
    subject: gettext('Thunderbolt Bridge'),
    width: 570,
    statics: {
        status(state) {
            return (
                {
                    connected: gettext('Connected'),
                    disconnected: gettext('Disconnected'),
                    waiting: gettext('Waiting for peer'),
                    stopped: gettext('Not running'),
                    pending: gettext('Pending changes'),
                    unpaired: gettext('Unpaired'),
                    restricted: gettext('Permission denied'),
                    missing: gettext('Peer unavailable'),
                    mismatch: gettext('Check the peer configuration'),
                    error: gettext('Connection error'),
                }[state] || ''
            );
        },
        renderPeer(value, state) {
            if (!value) {
                return '';
            }
            const p = PVE.Parser.parsePropertyString(value);
            const labels = [state === 'unpaired' ? '' : this.status(state)];
            if (PVE.Parser.parseBoolean(p.disconnected) && state !== 'disconnected') {
                labels.push(this.status('disconnected'));
            }
            const status = labels.filter(Boolean).join(' · ');
            const target =
                p.bridge ||
                (p.vmid
                    ? 'VM ' + p.vmid + ' · ' + p['remote-host'] + ':' + p['remote-port']
                    : gettext('Unpaired'));
            return Ext.htmlEncode(
                p.host + ':' + p.port + ' ↔ ' + target + (status ? ' (' + status + ')' : ''),
            );
        },
        request(url, method = 'GET', params) {
            // pveproxy rejects a DELETE body. Keep both optimistic lock digests in the URL.
            if (method === 'DELETE' && params) {
                url += '?' + Ext.Object.toQueryString(params);
                params = undefined;
            }
            return new Promise((resolve, reject) => {
                Proxmox.Utils.API2Request({
                    url,
                    method,
                    params,
                    success: (response) => resolve(response.result.data),
                    failure: (response) => {
                        const msg = response.result?.message || response.htmlStatus;
                        const reason = msg
                            .replace(/VM [0-9]+ configuration changed/, 'VM configuration changed')
                            .trim();
                        reject(new Error(gettext(reason)));
                    },
                });
            });
        },
        async change(node, vmid, key, value, revert = false) {
            const api = PVE.qemu.ThunderboltPeerEdit;
            const url = '/nodes/' + node + '/qemu/' + vmid + '/tbpeer/' + key;
            const info = await api.request(url);
            if (info.restricted || info.value !== value) {
                throw new Error(gettext('Check the peer configuration'));
            }
            if (revert && info.canRevert === 0) {
                throw new Error(gettext('No pending Thunderbolt change'));
            }
            if (info.remote && revert) {
                const confirmed = await api.confirm(
                    gettext('Revert the pending change on both VMs?'),
                );
                if (!confirmed) {
                    return;
                }
            }
            const params = { digest: info.digest };
            if (info.remote) {
                params['peer-digest'] = info.remote.digest;
            }
            const result = await api.request(
                url + (revert ? '/revert' : ''),
                revert ? 'POST' : 'DELETE',
                params,
            );
            api.pending(result);
        },
        confirm(message) {
            return new Promise((resolve) =>
                Ext.Msg.confirm(gettext('Confirm'), message, (btn) => resolve(btn === 'yes')),
            );
        },
        pending(result) {
            if (result?.restart?.length) {
                Ext.Msg.alert(
                    gettext('Pending changes'),
                    gettext('Power off and start these VMs') + ' · ' + result.restart.join(', '),
                );
            }
        },
        watch(view, url, update, enabled = () => true) {
            let busy = false;
            const active = () =>
                !view.destroyed && view.isVisible(true) && !document.hidden && enabled();
            const refresh = async () => {
                if (busy || !active()) {
                    return;
                }
                busy = true;
                let info;
                try {
                    info = await PVE.qemu.ThunderboltPeerEdit.request(url);
                } catch {
                    info = null;
                } finally {
                    busy = false;
                }
                if (active()) {
                    update(info);
                }
            };
            const task = Ext.TaskManager.start({ interval: 3000, run: refresh });
            view.on('destroy', () => Ext.TaskManager.stop(task), null, { single: true });
        },
        ports(host, port, entries, selected) {
            const models = new Map(PVE.qemu.Thunderbolt.models);
            const names = new Map(
                entries.map((e) => [e.host, e.host + ' · ' + (models.get(e.model) || e.model)]),
            );
            const select = () => {
                const options = entries
                    .filter((e) => e.host === host.getValue())
                    .map((e) => [String(e.port), gettext('Port') + ' ' + e.port]);
                port.clearValue();
                port.setComboItems(options);
                if (options.length) {
                    port.setValue(options[0][0]);
                }
            };
            if (host.portListener) {
                host.un('change', host.portListener);
            }
            host.clearValue();
            host.setComboItems([...names]);
            host.setValue(names.has(selected?.host) ? selected.host : [...names.keys()][0]);
            select();
            if (
                selected?.port &&
                entries.some(
                    (e) => e.host === selected.host && Number(e.port) === Number(selected.port),
                )
            ) {
                port.setValue(String(selected.port));
            }
            host.portListener = select;
            host.on('change', select);
            if (!entries.length) {
                host.markInvalid(gettext('No free USB4 port'));
            }
        },
    },

    async submit() {
        const me = this;
        if (me.saving || !me.info || me.stale || !me.down('form').getForm().isValid()) {
            return;
        }
        const api = PVE.qemu.ThunderboltPeerEdit;
        const params = {
            host: me.localHost.getValue(),
            port: me.localPort.getValue(),
            digest: me.info.digest,
            disconnected: me.disconnect.getValue() ? 1 : 0,
        };
        const add = me.isCreate || me.info.state === 'unpaired';
        const repair = me.info.state === 'mismatch';
        if (me.mode.getValue() === 'bridge') {
            params.bridge = me.bridge.getValue();
        } else {
            if (!me.remoteInfo || !me.otherVM.getValue()) {
                return;
            }
            params['peer-vmid'] = me.otherVM.getValue();
            params['remote-host'] = me.remoteHost.getValue();
            params['remote-port'] = me.remotePort.getValue();
            params['peer-digest'] = me.remoteInfo.digest;
            if (repair && me.match.getValue()) {
                params['peer-id'] = me.match.getValue();
            }
        }
        if (add && me.confid) {
            params.id = me.confid;
        }
        if (
            repair &&
            !(await api.confirm(
                gettext('Synchronize the selected ports and disconnect state on both VMs?'),
            ))
        ) {
            return;
        }
        if (me.destroyed || me.stale) {
            return;
        }
        me.saving = true;
        me.setLoading(true);
        try {
            const result = await api.request(
                add ? me.base : me.base + '/' + me.confid + (repair ? '/repair' : ''),
                add || repair ? 'POST' : 'PUT',
                params,
            );
            me.close();
            api.pending(result);
        } catch (error) {
            Ext.Msg.alert(gettext('Error'), Ext.htmlEncode(error.message));
        } finally {
            me.saving = false;
            if (!me.destroyed) {
                me.setLoading(false);
            }
        }
    },

    initComponent() {
        const me = this;
        const api = PVE.qemu.ThunderboltPeerEdit;
        const { node, vmid } = me.pveSelNode.data;
        const root = '/nodes/' + node + '/qemu';
        me.base = root + '/' + vmid + '/tbpeer';
        me.isCreate = !me.confid;
        me.url = me.base;
        const combo = (name, fieldLabel) =>
            Ext.create('Proxmox.form.KVComboBox', {
                name,
                fieldLabel,
                comboItems: [],
                allowBlank: false,
            });
        me.mode = combo('mode', gettext('Connection type'));
        me.mode.setComboItems([
            ['vm', gettext('Peer VM')],
            ['bridge', gettext('Host bridge')],
        ]);
        me.mode.setValue('vm');
        me.mode.setReadOnly(!me.isCreate);
        me.localHost = combo('host', gettext('Local controller'));
        me.localPort = combo('port', gettext('Local port'));
        me.otherVM = combo('other', gettext('Peer VM'));
        me.remoteHost = combo('remote-host', gettext('Peer controller'));
        me.remotePort = combo('remote-port', gettext('Peer port'));
        me.match = combo('peer-id', gettext('Peer bridge'));
        me.match.hide();
        me.match.disable();
        me.bridge = Ext.create('PVE.form.BridgeSelector', {
            name: 'bridge',
            fieldLabel: gettext('Host bridge'),
            autoSelect: false,
            allowBlank: false,
            hidden: true,
            disabled: true,
        });
        const hint = Ext.create('Ext.form.field.Display', {
            hidden: true,
            value: gettext(
                'For Internet access, enable DHCP or configure an address, gateway and DNS on the guest Thunderbolt interface.',
            ),
        });
        me.disconnect = Ext.create('Proxmox.form.Checkbox', {
            name: 'disconnected',
            fieldLabel: gettext('Disconnect'),
        });
        const display = (label) =>
            Ext.create('Ext.form.field.Display', { fieldLabel: label, submitValue: false, htmlEncode: false });
        const local = display(gettext('Local VM'));
        local.setValue(Ext.htmlEncode(String(vmid)));
        const status = display(gettext('Connection status'));
        const diff = display(gettext('Check the peer configuration'));
        diff.hide();
        me.mon(me.mode, 'change', (_, mode) => {
            hint.setVisible(mode === 'bridge');
            if (mode === 'bridge') {
                me.bridge.setNodename(node);
            }
            for (const f of [me.otherVM, me.remoteHost, me.remotePort, me.bridge]) {
                const visible = (f === me.bridge) === (mode === 'bridge');
                f.setVisible(visible);
                f.setDisabled(!visible);
            }
        });
        me.items = [
            me.mode,
            local,
            me.localHost,
            me.localPort,
            me.otherVM,
            me.match,
            me.remoteHost,
            me.remotePort,
            me.bridge,
            hint,
            diff,
            status,
            me.disconnect,
        ];
        me.callParent();
        const fail = (error) => {
            if (!me.destroyed) {
                Ext.Msg.alert(gettext('Error'), Ext.htmlEncode(error.message));
            }
        };
        let latest;
        const update = (info) => {
            latest = info;
            let msg = api.status(info?.state || 'error');
            if (info) {
                me.stale =
                    info.digest !== me.info.digest ||
                    info.remote?.digest !== me.info.remote?.digest ||
                    info.restricted ||
                    info.state === 'missing';
                if (me.stale) {
                    msg += ' · ' + gettext('VM configuration changed, please reload');
                }
            }
            if (info?.restart?.length) {
                msg +=
                    ' · ' +
                    gettext('Power off and start these VMs') +
                    ' ' +
                    info.restart.join(', ');
            }
            if (info?.deleting) {
                msg += ' · ' + gettext('Pending removal');
            }
            const lines = [Ext.htmlEncode(msg)];
            if (info?.restart?.length) {
                for (const side of [info, info.remote]) {
                    if (side?.current) {
                        lines.push(
                            gettext('Current link') +
                                ' · VM ' +
                                side.vmid +
                                ' · ' +
                                api.renderPeer(side.current),
                        );
                    }
                }
            }
            status.setValue(lines.join('<br>'));
            const r = info?.remote;
            const mismatch = info?.state === 'mismatch' && r;
            diff.setVisible(!!mismatch);
            if (mismatch) {
                const candidate = r.choices?.find((entry) => entry.id === me.match.getValue());
                const value = r.value || candidate?.value;
                diff.setValue(
                    [
                        vmid + ' · ' + api.renderPeer(info.value),
                        r.vmid + ' · ' + (value ? api.renderPeer(value) : gettext('Unpaired')),
                    ].join('<br>'),
                );
            }
        };
        const loadPeer = async (_, id) => {
            const generation = ++me.generation;
            me.remoteInfo = undefined;
            if (me.remoteHost.portListener) {
                me.remoteHost.un('change', me.remoteHost.portListener);
            }
            me.remoteHost.clearValue();
            me.remotePort.clearValue();
            me.remoteHost.setComboItems([]);
            me.remotePort.setComboItems([]);
            if (!id) {
                return;
            }
            try {
                const info = await api.request(
                    root + '/' + id + '/tbpeer/ports',
                    'GET',
                    me.match.getValue() ? { exclude: me.match.getValue() } : undefined,
                );
                if (me.destroyed || generation !== me.generation) {
                    return;
                }
                if (me.info.remote && me.info.remote.digest !== info.digest) {
                    throw new Error(gettext('VM configuration changed, please reload'));
                }
                me.remoteInfo = info;
                const candidate = me.info.remote?.choices?.find(
                    (entry) => entry.id === me.match.getValue(),
                );
                api.ports(
                    me.remoteHost,
                    me.remotePort,
                    info.ports,
                    PVE.Parser.parsePropertyString(candidate?.value),
                );
            } catch (error) {
                if (generation === me.generation && !me.destroyed && me.mode.getValue() === 'vm') {
                    fail(error);
                }
            }
        };
        me.generation = 0;
        const load = async () => {
            const url = me.base + '/' + (me.confid || 'ports');
            const info = await api.request(url);
            if (me.destroyed) {
                return;
            }
            if (info.canRemove === 0) {
                throw new Error(gettext('Permission denied'));
            }
            if (info.restricted || info.state === 'missing') {
                throw new Error(api.status(info.state));
            }
            me.info = info;
            const p = PVE.Parser.parsePropertyString(info.value || '') || {};
            local.setValue(Ext.htmlEncode(vmid + ' · ' + (info.name || '')));
            api.ports(me.localHost, me.localPort, info.ports, p);
            me.disconnect.setValue(PVE.Parser.parseBoolean(p.disconnected));
            if (p.bridge) {
                me.mode.setValue('bridge');
                me.bridge.setValue(p.bridge);
            } else if (info.remote) {
                const r = (me.remoteInfo = info.remote);
                me.otherVM.setComboItems([
                    [String(r.vmid), r.vmid + ' · ' + Ext.htmlEncode(r.name || '')],
                ]);
                me.otherVM.setValue(String(r.vmid));
                me.otherVM.setReadOnly(true);
                api.ports(me.remoteHost, me.remotePort, r.ports, {
                    host: p['remote-host'],
                    port: p['remote-port'],
                });
                if (info.state === 'mismatch' && !r.id && r.choices.length) {
                    me.match.setComboItems(
                        r.choices.map((c) => [c.id, c.id + ' · ' + api.renderPeer(c.value)]),
                    );
                    me.match.enable();
                    me.match.show();
                    me.mon(me.match, 'change', (_, id) => {
                        update(latest);
                        loadPeer(null, id ? r.vmid : undefined);
                    });
                }
            } else {
                const vms = await api.request(root);
                if (me.destroyed) {
                    return;
                }
                me.otherVM.setComboItems(
                    vms
                        .filter((v) => Number(v.vmid) !== Number(vmid) && !v.template)
                        .map((v) => [
                            String(v.vmid),
                            v.vmid + ' · ' + Ext.htmlEncode(v.name || ''),
                        ]),
                );
                me.mon(me.otherVM, 'change', loadPeer);
            }
            if (!me.isCreate) {
                update(info);
                api.watch(me, url, update);
            } else {
                status.hide();
            }
        };
        me.setLoading(true);
        load()
            .catch((error) => {
                fail(error);
                me.close();
            })
            .finally(() => {
                if (!me.destroyed) {
                    me.setLoading(false);
                }
            });
    },
});
