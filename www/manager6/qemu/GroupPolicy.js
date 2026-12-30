Ext.define('PVE.qemu.GroupPolicy', {
    singleton: true,

    active: function () {
        return Boolean(Ext.state.Manager.get('GuiCap')?.vms?.['fygo-policy']);
    },

    summary: function (data) {
        const limits = data.limits ?? {};
        const usage = data.usage ?? {};
        const parts = [];
        for (const [key, label] of [
            ['max-memory', gettext('Memory')],
            ['max-vcpus', gettext('Total threads')],
            ['max-disk-bytes', gettext('Total disk size')],
        ]) {
            if (!limits[key]) {
                continue;
            }
            const fmt = (n) =>
                key === 'max-disk-bytes'
                    ? Proxmox.Utils.format_size(Number(n))
                    : Number(n) + (key === 'max-memory' ? ' MiB' : '');
            let limit = fmt(limits[key]);
            let current = usage[key] === undefined ? undefined : fmt(usage[key]);
            // Rounding to MiB can conceal a small excess or remaining allowance.
            if (
                key === 'max-disk-bytes' &&
                current === limit &&
                String(usage[key]) !== String(limits[key])
            ) {
                current = usage[key] + ' B';
                limit = limits[key] + ' B';
            }
            parts.push(label + ' ' + (current === undefined ? '' : current + ' / ') + limit);
        }
        if (Object.keys(data.violations ?? {}).length) {
            parts.push(gettext('Reduce usage before starting the VM.'));
        }
        return parts.join(' · ');
    },

    idParams: function (field) {
        return this.active() && field.guestType === 'lxc' ? { 'guest-type': 'lxc' } : {};
    },

    preview: function (field, value) {
        if (!this.active() || field.guestType !== 'qemu') {
            return;
        }
        const seq = (field.policySeq = (field.policySeq ?? 0) + 1);
        field.policyError = undefined;
        field.inputEl?.dom.removeAttribute('title');
        const win = field.up('window');
        if (win) {
            this.banner(win, '');
        }
        if (!Ext.isNumeric(value) || value < 100 || value > 999999999) {
            return;
        }
        Proxmox.Utils.API2Request({
            url: '/access/group-policy/effective',
            method: 'GET',
            params: { vmid: value },
            success: ({ result }) => {
                if (field.destroyed || field.policySeq !== seq) {
                    return;
                }
                const data = result.data;
                if (data.restricted && !data.limits) {
                    field.policyError =
                        gettext('VMID ranges') +
                        ' ' +
                        data.ranges.map(([lo, hi]) => (lo === hi ? lo : lo + '-' + hi)).join(', ');
                }
                const msg = field.policyError || this.summary(data);
                field.inputEl?.dom.setAttribute('title', msg);
                if (field.rendered) {
                    field.validate();
                }
                if (win && !win.destroyed) {
                    this.banner(win, msg);
                }
            },
        });
    },

    banner: function (panel, msg) {
        if (!panel.customLimitBar && msg) {
            panel.customLimitBar = panel.addDocked({
                xtype: 'component',
                dock: 'top',
                padding: 6,
                style: 'white-space:normal',
                html: '',
            })[0];
        }
        panel.customLimitBar?.update(Ext.String.htmlEncode(msg));
        panel.customLimitBar?.setVisible(Boolean(msg));
    },

    // Compare serialized form values, since defaults such as KSM and CPU type
    // may be represented by a delete or an explicit value absent from the config.
    // Including those unrelated options would block a quota reduction.
    changedValues: function (initial, values) {
        const changes = {};
        for (const [key, value] of Object.entries(values)) {
            if (key !== 'delete' && value !== initial[key]) {
                changes[key] = value;
            }
        }
        const removed = new Set(initial.delete?.split(','));
        const pending = values.delete?.split(',').filter((key) => !removed.has(key));
        if (pending?.length) {
            changes.delete = pending.join(',');
        }
        return changes;
    },

    trackChanges: function (editor) {
        if (!this.active()) {
            return;
        }
        const getValues = editor.getValues.bind(editor);
        const initial = getValues();
        editor.getValues = (dirtyOnly) => {
            const values = getValues(dirtyOnly);
            return dirtyOnly ? values : this.changedValues(initial, values);
        };
    },

    restrictDevices: function (panel, type, ids) {
        const mapping = type === 'pci' ? 'mapping' : 'mapped';
        const fields = { raw: 'host', hostdevice: 'hostdevice', port: 'port', mapped: mapping };
        for (const radio of panel.query('radiofield')) {
            const key = fields[radio.inputValue];
            if (!key || (key === mapping && ids.length)) {
                continue;
            }
            radio.disable();
            const selector = panel.down('[name=' + key + ']');
            // A selected, disabled radio is still checked. Ext bindings can
            // therefore enable the selector again when the VM config arrives.
            selector.collapse();
            selector.setReadOnly(true);
            selector.validator = () => gettext('Device mapping is not allowed by group policy');
            selector.validate();
        }
        const field = panel.down('[name=' + mapping + ']');
        field.getStore().addFilter({
            id: 'policy',
            filterFn: (r) => ids.includes(r.get(field.valueField)),
        });
    },

    attach: function (panel, type) {
        if (!this.active()) {
            return;
        }
        const match = panel.url?.match?.(/nodes\/([^/]+)\/qemu\/(\d+)/);
        const node = panel.pveSelNode?.data.node ?? panel.nodename ?? match?.[1];
        const vmid = panel.pveSelNode?.data.vmid ?? panel.vmid ?? match?.[2];
        if (!node || !vmid) {
            return;
        }
        if (type) {
            Proxmox.Utils.API2Request({
                url: '/access/group-policy/effective',
                method: 'GET',
                params: { vmid },
                success: ({ result }) => {
                    if (panel.destroyed || !result.data.limits) {
                        return;
                    }
                    const ids = result.data.limits[type + '-mappings'].split(',').filter(Boolean);
                    this.restrictDevices(panel, type, ids);
                    this.banner(
                        panel,
                        gettext('Allowed mappings') + ' · ' + (ids.join(', ') || gettext('None')),
                    );
                },
            });
            return;
        }
        let nextRefresh = 0;
        const refresh = () => {
            nextRefresh = Infinity;
            const seq = (panel.limitSeq = (panel.limitSeq ?? 0) + 1);
            Proxmox.Utils.API2Request({
                url: '/nodes/' + node + '/qemu/' + vmid + '/custom-limits',
                method: 'GET',
                callback: () => {
                    if (panel.limitSeq === seq) {
                        nextRefresh = Date.now() + 10000;
                    }
                },
                success: ({ result }) => {
                    if (!panel.destroyed && panel.limitSeq === seq) {
                        this.banner(panel, this.summary(result.data));
                    }
                },
            });
        };
        if (panel.rstore) {
            let previous;
            panel.mon(panel.rstore, 'load', (store, records, ok) => {
                const signature = JSON.stringify(
                    records.map((r) => [r.id, r.data.value, r.data.pending, r.data.delete]),
                );
                // Policy edits do not alter the VM configuration. Recheck on
                // existing hardware polls without querying disk sizes every time.
                if (ok && (signature !== previous || Date.now() >= nextRefresh)) {
                    previous = signature;
                    refresh();
                }
            });
        } else {
            refresh();
        }
    },
});
