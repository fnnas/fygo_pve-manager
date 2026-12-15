Ext.define('PVE.form.QemuCustomMachineSelector', {
    extend: 'Ext.container.Container',
    alias: 'widget.pveQemuCustomMachineSelector',
    layout: 'anchor',
    defaultType: 'combobox',
    defaults: {
        anchor: '100%',
        queryMode: 'local',
        valueField: 'id',
        displayField: 'label',
        editable: false,
        forceSelection: true,
        allowBlank: false,
        // The wizard enables nested fields directly when activating the System step.
        bind: { disabled: '{!custom}' },
        submitValue: false,
    },

    statics: {
        catalog(entries) {
            const vendors = new Map();
            const models = new Map();
            for (const { type, id, profile } of entries) {
                if (type !== 'custom' || profile?.name !== id) {
                    continue;
                }
                const { manufacturer: vendor, product, version, sku } = profile.smbios ?? {};
                const series = profile.series ?? {};
                const brand = vendor || gettext('Other');
                const key = series.id ?? id;
                if (!vendors.has(brand)) {
                    vendors.set(brand, new Map());
                }
                const groups = vendors.get(brand);
                if (!groups.has(key)) {
                    groups.set(key, { id: key, label: series.label ?? product ?? id, members: [] });
                }
                const model = {
                    id,
                    brand,
                    key,
                    number: series.number,
                    label: series.model?.replace(' / ', ' · ') ?? product ?? id,
                    search: [
                        id,
                        brand,
                        product,
                        version,
                        sku,
                        profile.cpuBrand,
                        series.platform,
                        series.model,
                    ]
                        .filter(Boolean)
                        .join(' ')
                        .toLowerCase(),
                };
                models.set(id, model);
                groups.get(key).members.push(model);
            }
            const natural = new Intl.Collator('en', { numeric: true });
            for (const groups of vendors.values()) {
                for (const group of groups.values()) {
                    group.members.sort(
                        (a, b) => a.number - b.number || natural.compare(a.label, b.label),
                    );
                    const numbers = group.members.map((m) => m.number).filter(Number.isInteger);
                    if (numbers.length) {
                        group.label = group.label.replace('(n)', '［' + numbers.join('/') + '］');
                    }
                    group.label = group.label.replace(' / ', ' · ');
                    for (const model of group.members) {
                        model.context = model.brand + ' · ' + group.label;
                    }
                }
            }
            return { vendors, models, natural };
        },
    },

    items: [
        {
            itemId: 'vendor',
            fieldLabel: gettext('Manufacturer'),
            store: { fields: ['id', 'label'] },
            triggers: {
                clear: {
                    cls: 'x-form-clear-trigger',
                    handler: (field) => field.clearValue(),
                },
            },
        },
        {
            itemId: 'series',
            fieldLabel: gettext('Product series'),
            store: { fields: ['id', 'label'] },
        },
        {
            itemId: 'model',
            name: 'custom_machine',
            fieldLabel: gettext('Product model'),
            submitValue: true,
            editable: true,
            queryCaching: false,
            emptyText: gettext('Search by model or ID'),
            store: { fields: ['id', 'label', 'context', 'search', 'brand', 'key'] },
            // Form loads may restore an ID outside the previously selected series.
            findRecordByValue(id) {
                return this.getStore().getById(id) || false;
            },
            listConfig: {
                itemTpl: '<div>{label:htmlEncode}</div><small>{context:htmlEncode}</small>',
            },
            validator() {
                const selector = this.ownerCt;
                return (
                    selector?.loadError ||
                    (!selector?.catalog
                        ? gettext('Loading...')
                        : selector.catalog.models.has(this.getValue()) ||
                          gettext('No custom machine is available on this node.'))
                );
            },
        },
        {
            xtype: 'displayfield',
            itemId: 'details',
            userCls: 'pmx-hint',
            hidden: true,
        },
    ],

    getValue() {
        return this.getComponent('model')?.getValue();
    },

    setNodename(nodename) {
        if (this.nodename !== nodename) {
            this.nodename = nodename;
            this.loadMachines();
        }
    },

    setArch(arch) {
        if (this.arch !== arch) {
            this.arch = arch;
            this.loadMachines();
        }
    },

    // Rebuild parents from the canonical ID on edit and on direct searches.
    choose(brand, key, id) {
        const me = this;
        if (!me.catalog || me.updating) {
            return;
        }
        me.updating = true;
        const { vendors, models, natural } = me.catalog;
        const vendor = me.getComponent('vendor');
        const series = me.getComponent('series');
        const field = me.getComponent('model');
        const details = me.getComponent('details');
        const current = models.get(id);
        brand = current?.brand ?? brand;
        key = current?.key ?? key;
        if (!brand && !id && vendors.size === 1) {
            brand = vendors.keys().next().value;
        }
        vendor.setValue(brand ?? null);
        const groups = vendors.get(brand);
        const options = Array.from(groups?.values() ?? []).sort((a, b) =>
            natural.compare(a.id, b.id),
        );
        series.getStore().setData(options);
        if (!key && options.length === 1) {
            key = options[0].id;
        }
        series.setValue(key ?? null);
        const group = groups?.get(key);
        if (!id && group?.members.length === 1) {
            id = group.members[0].id;
        }
        // Keyboard expansion can skip beforequery. Keep the scope on the store
        // independently of the transient search text, even while collapsed.
        const store = field.getStore();
        store.clearFilter();
        if (brand) {
            store.filterBy((r) => r.data.brand === brand && (!key || r.data.key === key));
        }
        field.setValue(id ?? null);
        const config = { machine: id, nodename: me.nodename };
        const board = PVE.qemu.Board;
        const profile = models.has(id) && board.profile(config);
        if (profile) {
            const info = [
                profile.cpuBrand ?? profile.series?.platform,
                profile.smbios?.version,
                profile.smbios?.sku,
                'SATA × ' + board.sata(config).length,
                'NVMe × ' + board.storagePorts(config).nvme.length,
            ];
            details.setValue(Ext.String.htmlEncode(info.filter(Boolean).join(' · ')));
        }
        details.setVisible(!!profile);
        me.updating = false;
        field.validate();
        me.fireEvent('change', me, profile ? id : null);
    },

    loadMachines() {
        const me = this;
        if (!me.initializedFields || me.destroyed || me.destroying) {
            return;
        }
        const field = me.getComponent('model');
        const request = (me.machineRequest = (me.machineRequest ?? 0) + 1);
        me.catalog = undefined;
        me.loadError = undefined;
        me.pendingModel = field.getValue() || me.pendingModel;
        for (const name of ['vendor', 'series', 'model']) {
            const store = me.getComponent(name).getStore();
            store.clearFilter();
            store.removeAll();
        }
        me.getComponent('details').hide();
        if (me.pendingModel) {
            me.fireEvent('change', me, null);
        }
        field.validate();
        if (!me.nodename || me.arch !== 'x86_64') {
            return;
        }
        Proxmox.Utils.API2Request({
            url: `/nodes/${encodeURIComponent(me.nodename)}/capabilities/qemu/machines`,
            method: 'GET',
            params: { arch: me.arch },
            success(response) {
                if (me.destroyed || me.destroying || request !== me.machineRequest) {
                    return;
                }
                const entries = response.result.data;
                PVE.qemu.Board.remember(entries, me.nodename);
                const id = field.getValue() || me.pendingModel;
                me.pendingModel = undefined;
                const catalog = me.self.catalog(entries);
                const { vendors, models, natural } = catalog;
                const brands = [...vendors.keys()].sort(natural.compare);
                me.getComponent('vendor')
                    .getStore()
                    .setData(brands.map((v) => ({ id: v, label: v })));
                field.getStore().setData([...models.values()]);
                me.catalog = catalog;
                me.choose(null, null, models.has(id) ? id : null);
            },
            failure() {
                if (me.destroyed || me.destroying || request !== me.machineRequest) {
                    return;
                }
                me.loadError = gettext('Could not load custom machines.');
                field.validate();
            },
        });
    },

    initComponent() {
        const me = this;
        me.callParent();
        const vendor = me.getComponent('vendor');
        const series = me.getComponent('series');
        const field = me.getComponent('model');
        vendor.on('change', (box, value) => me.choose(value));
        series.on('change', (box, value) => me.choose(vendor.getValue(), value));
        field.on('change', (box, id) => {
            if (id) {
                me.choose(null, null, id);
            } else if (me.catalog && !me.updating) {
                me.getComponent('details').hide();
                me.fireEvent('change', me, null);
            }
        });
        field.on('collapse', () => field.getStore().removeFilter('model-search'));
        field.on('beforequery', (plan) => {
            const query = plan.query.trim().toLowerCase();
            const store = field.getStore();
            store.removeFilter('model-search');
            if (query) {
                store.addFilter({
                    id: 'model-search',
                    filterFn: (r) => r.data.search.includes(query),
                });
            }
            plan.query = '';
        });
        me.initializedFields = true;
        me.loadMachines();
    },
});
