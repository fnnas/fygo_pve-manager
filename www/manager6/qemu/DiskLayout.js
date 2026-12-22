Ext.define('PVE.qemu.DiskLayout', {
    extend: 'Ext.panel.Panel',
    alias: 'widget.pveDiskLayout',
    title: gettext('Preformat'),
    border: false,
    bodyPadding: 10,
    layout: 'anchor',

    statics: {
        summarize: function (value) {
            return value.replace(/,init-layout=([a-zA-Z0-9_-]+)/, (_match, encoded) => {
                const raw = atob(encoded.replace(/-/g, '+').replace(/_/g, '/'));
                const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
                const layout = JSON.parse(new TextDecoder().decode(bytes));
                const describe = (p) =>
                    [p.fs === 'none' ? gettext('Do not format') : p.fs, p.label]
                        .filter(Boolean)
                        .join(' ');
                const info =
                    layout.mode === 'whole'
                        ? describe(layout)
                        : layout.mode.toUpperCase() +
                          ' ' +
                          layout.parts
                              .map(
                                  (p) =>
                                      p.start + '–' + (p.end ?? '+' + p.size) + ' ' + describe(p),
                              )
                              .join(', ');
                return ', ' + gettext('Preformat') + ' ' + info;
            });
        },
    },

    initComponent: function () {
        const me = this;
        me.parts = [];
        me.items = [
            {
                xtype: 'combo',
                itemId: 'mode',
                submitValue: false,
                width: 405,
                fieldLabel: gettext('Initialization'),
                value: 'off',
                editable: false,
                queryMode: 'local',
                forceSelection: true,
                store: [
                    ['off', gettext('Leave blank')],
                    ['whole', gettext('Format without a partition table')],
                    ['gpt', 'GPT'],
                    ['mbr', 'MBR'],
                ],
                validator: () => me.problem || true,
                listeners: { change: () => me.refreshLayout() },
            },
            {
                xtype: 'container',
                itemId: 'whole',
                hidden: true,
                layout: 'anchor',
                items: me.fsFields({}, false),
            },
            {
                xtype: 'grid',
                itemId: 'parts',
                hidden: true,
                height: 185,
                anchor: '100%',
                store: { fields: ['start', 'finish', 'sizeText', 'kind', 'fs', 'label', 'name'] },
                columns: [
                    { text: gettext('Start'), dataIndex: 'start', width: 76 },
                    { text: gettext('End'), dataIndex: 'finish', width: 76 },
                    { text: gettext('Size'), dataIndex: 'sizeText', width: 88 },
                    { text: gettext('Type'), dataIndex: 'kind', width: 76 },
                    { text: gettext('File system'), dataIndex: 'fs', width: 95 },
                    {
                        text: gettext('Volume label'),
                        dataIndex: 'label',
                        flex: 1,
                        minWidth: 80,
                        renderer: Ext.String.htmlEncode,
                    },
                    {
                        text: gettext('Partition name'),
                        dataIndex: 'name',
                        width: 95,
                        renderer: Ext.String.htmlEncode,
                    },
                ],
                tbar: [
                    { text: gettext('Add'), iconCls: 'fa fa-plus', handler: () => me.editPart(-1) },
                    {
                        text: gettext('Edit'),
                        iconCls: 'fa fa-pencil',
                        handler: () => me.changeSelected(false),
                    },
                    {
                        text: gettext('Remove'),
                        iconCls: 'fa fa-trash-o',
                        handler: () => me.changeSelected(true),
                    },
                ],
                listeners: { itemdblclick: () => me.changeSelected(false) },
            },
            { xtype: 'component', itemId: 'preview', margin: '8 0 0 0' },
        ];
        me.callParent();
        me.ready = true;
    },

    setNode: function (node) {
        const me = this;
        if (!node || node === me.node) {
            return;
        }
        me.node = node;
        me.caps = undefined;
        const generation = (me.generation ?? 0) + 1;
        me.generation = generation;
        const update = (caps) => {
            if (!me.destroyed && generation === me.generation) {
                me.caps = caps;
                me.refreshLayout();
            }
        };
        Proxmox.Utils.API2Request({
            url: '/nodes/' + encodeURIComponent(node) + '/capabilities/qemu/disk-formats',
            method: 'GET',
            success: (response) => update(response.result.data),
            failure: () => update(null),
        });
    },

    fsFields: function (part, partition) {
        const me = this;
        const choices = [
            'ext4',
            'xfs',
            'btrfs',
            'f2fs',
            'ext3',
            'ext2',
            'fat12',
            'fat16',
            'fat32',
            'exfat',
            'ntfs',
            'udf',
            'swap',
            'jfs',
            'nilfs2',
            'reiserfs',
            'minix',
            'bfs',
            'apfs',
            'squashfs',
            'erofs',
            'cramfs',
        ].map((fs) => [fs, me.fsTitle(fs)]);
        if (partition) {
            choices.unshift(['none', gettext('Do not format')]);
        }
        const fs = part.fs ?? (partition ? 'none' : 'ext4');
        return [
            {
                xtype: 'combo',
                itemId: 'fs',
                fieldLabel: gettext('File system'),
                width: 405,
                store: choices,
                editable: false,
                queryMode: 'local',
                forceSelection: true,
                value: fs,
                submitValue: false,
                listeners: {
                    change: (field, value) => {
                        const label = field.ownerCt?.down('#label');
                        label?.setDisabled(me.noLabel(value));
                        if (!partition) {
                            me.refreshLayout();
                        }
                    },
                },
            },
            {
                xtype: 'textfield',
                itemId: 'label',
                width: 405,
                fieldLabel: gettext('Volume label'),
                value: part.label ?? '',
                disabled: me.noLabel(fs),
                submitValue: false,
                listeners: { change: () => !partition && me.refreshLayout() },
            },
        ];
    },

    fsTitle: function (fs) {
        if (fs === 'none') {
            return gettext('Do not format');
        }
        const suffix = ['squashfs', 'erofs', 'cramfs'].includes(fs)
            ? gettext('Read-only')
            : fs === 'apfs'
              ? gettext('Experimental')
              : ['reiserfs', 'bfs', 'minix'].includes(fs)
                ? gettext('Legacy')
                : '';
        return fs.toUpperCase() + (suffix ? ' (' + suffix + ')' : '');
    },

    noLabel: (fs) => ['none', 'squashfs', 'minix'].includes(fs),

    changeSelected: function (remove) {
        const me = this;
        const grid = me.down('#parts');
        const index = grid.getStore().indexOf(grid.getSelection()[0]);
        if (index < 0) {
            return;
        }
        if (remove) {
            me.parts.splice(index, 1);
            me.refreshLayout();
        } else {
            me.editPart(index);
        }
    },

    editPart: function (index) {
        const me = this;
        const gpt = me.mode === 'gpt';
        const p = me.parts[index] ?? {};
        const previous = me.ranges?.at(-1);
        const types = gpt
            ? [
                  ['c12a7328-f81f-11d2-ba4b-00a0c93ec93b', 'EFI System'],
                  ['21686148-6449-6e6f-744e-656564454649', 'BIOS Boot'],
                  ['0fc63daf-8483-4772-8e79-3d69d8477de4', 'Linux'],
                  ['0657fd6d-a4ab-43c4-84e5-0933c84b4f4f', 'Linux swap'],
                  ['e6d6d379-f507-44c2-a23c-238f2a3df928', 'Linux LVM'],
                  ['a19d880f-05fc-4d3b-a006-743f0f84911e', 'Linux RAID'],
                  ['ebd0a0a2-b9e5-4433-87c0-68b6b72699c7', 'Microsoft Basic Data'],
              ]
            : [
                  ['83', 'Linux'],
                  ['82', 'Linux swap'],
                  ['ef', 'EFI'],
                  ['8e', 'Linux LVM'],
                  ['fd', 'Linux RAID'],
                  ['07', 'NTFS / exFAT'],
                  ['0c', 'FAT32'],
              ];
        const custom = p.type && !types.some(([code]) => code === p.type);
        const start = previous ? Math.ceil(previous.to) : 1;
        const win = Ext.create('Ext.window.Window', {
            title: gettext('Partition'),
            modal: true,
            width: 480,
            bodyPadding: 12,
            layout: 'anchor',
            defaults: { width: 440, labelWidth: 145, xtype: 'textfield' },
            items: [
                {
                    xtype: 'displayfield',
                    value: gettext('Examples: 1MiB, 16GiB, 50%. Use 100% for all remaining space.'),
                },
                { itemId: 'start', fieldLabel: gettext('Start'), value: p.start ?? start + 'MiB' },
                {
                    xtype: 'combo',
                    itemId: 'boundary',
                    fieldLabel: gettext('Specify'),
                    editable: false,
                    queryMode: 'local',
                    value: p.size ? 'size' : 'end',
                    store: [
                        ['end', gettext('End')],
                        ['size', gettext('Size')],
                    ],
                },
                {
                    itemId: 'limit',
                    fieldLabel: gettext('End or size'),
                    value: p.end ?? p.size ?? '100%',
                },
                ...me.fsFields(p, true),
                {
                    itemId: 'name',
                    fieldLabel: gettext('Partition name'),
                    hidden: !gpt,
                    value: p.name ?? '',
                    maxLength: 36,
                },
                {
                    xtype: 'combo',
                    itemId: 'type',
                    fieldLabel: gettext('Partition type'),
                    editable: false,
                    queryMode: 'local',
                    store: [
                        ['auto', gettext('Automatic')],
                        ...types,
                        ['custom', gettext('Custom')],
                    ],
                    value: custom ? 'custom' : (p.type ?? 'auto'),
                    listeners: {
                        change: (field, v) =>
                            field.ownerCt?.down('#custom')?.setVisible(v === 'custom'),
                    },
                },
                {
                    itemId: 'custom',
                    fieldLabel: gpt ? 'GUID' : gettext('MBR type code'),
                    hidden: !custom,
                    value: custom ? p.type : '',
                },
                {
                    xtype: 'checkbox',
                    itemId: 'logical',
                    boxLabel: gettext('Logical partition'),
                    hidden: gpt,
                    checked: !!p.logical,
                    listeners: {
                        change: (field, v) => {
                            if (index < 0 && field.ownerCt) {
                                const pos = field.ownerCt.down('#start');
                                if (pos.getValue() === start + (v ? 0 : 1) + 'MiB') {
                                    pos.setValue(start + (v ? 1 : 0) + 'MiB');
                                }
                            }
                        },
                    },
                },
                {
                    xtype: 'checkbox',
                    itemId: 'active',
                    boxLabel: gettext('Active partition'),
                    hidden: gpt,
                    checked: !!p.active,
                },
            ],
            buttons: [
                {
                    text: gettext('OK'),
                    handler: () => {
                        const value = (key) => win.down('#' + key).getValue();
                        const normalize = (s) =>
                            s
                                .trim()
                                .replace(/\s+/g, '')
                                .replace(/mib$/i, 'MiB')
                                .replace(/gib$/i, 'GiB');
                        const row = {
                            start: normalize(value('start')),
                            [value('boundary')]: normalize(value('limit')),
                            fs: value('fs'),
                        };
                        if (!me.noLabel(row.fs) && value('label')) {
                            row.label = value('label');
                        }
                        if (value('type') !== 'auto') {
                            row.type =
                                value('type') === 'custom' ? value('custom').trim() : value('type');
                        }
                        if (gpt) {
                            row.name = value('name');
                        } else {
                            row.active = Number(value('active'));
                            row.logical = Number(value('logical'));
                        }
                        const parts = me.parts.slice();
                        parts.splice(index < 0 ? parts.length : index, index < 0 ? 0 : 1, row);
                        try {
                            parts.sort((a, b) => me.position(a.start) - me.position(b.start));
                            me.calculate(parts);
                        } catch (err) {
                            Ext.Msg.alert(gettext('Partition'), Ext.String.htmlEncode(err.message));
                            return;
                        }
                        me.parts = parts;
                        me.refreshLayout();
                        win.close();
                    },
                },
                { text: gettext('Cancel'), handler: () => win.close() },
            ],
        });
        win.show();
    },

    position: function (value, last) {
        const match = /^(\d{1,12}(?:\.\d{1,6})?)(MiB|GiB|%)$/.exec(value);
        if (!match || (match[2] === '%' && Number(match[1]) > 100)) {
            throw new Error(gettext('Use MiB, GiB or a percentage.'));
        }
        if (last !== undefined && match[2] === '%') {
            if (Number(match[1]) === 0) {
                return 1;
            }
            if (Number(match[1]) === 100) {
                return last;
            }
        }
        return Math.floor(
            Number(match[1]) * (match[2] === '%' ? this.mib / 100 : match[2] === 'GiB' ? 1024 : 1),
        );
    },

    checkFS: function (p, size) {
        const me = this;
        if (p.fs === 'none') {
            return;
        }
        const limit = me.caps?.formats?.[p.fs];
        if (limit === undefined || limit < 0) {
            throw new Error(gettext('Formatter unavailable on this node') + ' (' + p.fs + ')');
        }
        const label = p.label ?? '';
        const length = ['ntfs', 'exfat', 'udf'].includes(p.fs)
            ? label.length
            : new TextEncoder().encode(label).length;
        if (
            length > limit ||
            (p.fs.startsWith('fat') && /[^a-zA-Z0-9 _.-]/.test(label)) ||
            (p.fs === 'xfs' && /\s/.test(label))
        ) {
            throw new Error(gettext('Invalid or too long volume label') + ' (' + p.fs + ')');
        }
        if (p.fs === 'btrfs' && size < 16) {
            throw new Error(gettext('Btrfs requires at least 16 MiB'));
        }
        // Match DiskLayout.pm in bytes, including fractional MiB at the end of GPT disks.
        const mib = 1048576;
        const minimum = {
            ext3: (me.sector === 4096 ? 8 : 2) * mib,
            f2fs: 44 * mib,
            jfs: 16 * mib,
            nilfs2: 128 * mib + 4096,
            reiserfs: 32 * mib + 81920,
            exfat: 2 * mib + 16384,
            ntfs: mib + me.sector,
            fat16: me.sector === 4096 ? 64 * mib : 8 * mib + 16384,
        }[p.fs];
        if (size * mib < minimum) {
            throw new Error(
                gettext('Minimum size') + ' (' + p.fs + '): ' + Math.ceil(minimum / mib) + ' MiB',
            );
        }
        if (
            (p.fs === 'xfs' && size < 300) ||
            (p.fs === 'bfs' && size > 4096) ||
            (p.fs === 'fat12' && size >= me.sector / 2) ||
            (p.fs === 'fat16' && size >= me.sector * 8) ||
            (p.fs === 'fat32' && size < (66560 * me.sector) / 1048576) ||
            (me.sector !== 512 && ['minix', 'bfs', 'cramfs'].includes(p.fs))
        ) {
            throw new Error(
                gettext('Unsupported file system size or sector size') + ' (' + p.fs + ')',
            );
        }
    },

    calculate: function (parts) {
        const me = this;
        const gpt = me.mode === 'gpt';
        const last = me.mib - (gpt ? (16384 + me.sector) / 1048576 : 0);
        if (parts.length > 128 || (!gpt && (me.mib * 1048576) / me.sector > 2 ** 32)) {
            throw new Error(gettext('Partition table limit exceeded.'));
        }
        let next = 1;
        let extended;
        let active = false;
        let primary = 0;
        const ranges = parts.map((p, i) => {
            const from = me.position(p.start, last);
            const to = p.size
                ? from + me.position(p.size)
                : me.position(p.end, last);
            if (from < next || to <= from || to > last) {
                throw new Error(gettext('Overlapping, empty or out-of-range partition.'));
            }
            if (p.logical) {
                if (from < next + 1 || (extended && !parts[i - 1]?.logical)) {
                    throw new Error(
                        gettext(
                            'Group logical partitions together and leave 1 MiB before each one.',
                        ),
                    );
                }
                extended ??= { from: from - 1 };
                extended.to = to;
            } else {
                primary++;
            }
            if (!gpt && (primary + Number(!!extended) > 4 || (p.active && (active || p.logical)))) {
                throw new Error(
                    gettext(
                        'MBR permits four primary entries including the extended partition and one active primary.',
                    ),
                );
            }
            active ||= !!p.active;
            if (
                p.type !== undefined &&
                (gpt
                    ? !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(p.type) ||
                      !/[1-9a-f]/i.test(p.type)
                    : !/^[\da-f]{2}$/i.test(p.type) || /^(00|05|0f|85|ee)$/i.test(p.type))
            ) {
                throw new Error(gettext('Invalid partition type.'));
            }
            if (p.name?.length > 36 || /["\\]/.test(p.name ?? '')) {
                throw new Error(gettext('Invalid partition name.'));
            }
            me.checkFS(p, to - from);
            next = to;
            return { from, to };
        });
        return { ranges, extended };
    },

    refreshLayout: function () {
        const me = this;
        if (!me.ready || me.destroyed || me.destroying) {
            return;
        }
        const field = me.down('#mode');
        const mode = field.getValue();
        const table = mode === 'gpt' || mode === 'mbr';
        if (me.mode !== mode) {
            me.layouts ??= {};
            me.layouts[me.mode] = me.parts;
            me.parts = me.layouts[mode] ?? [];
            me.mode = mode;
        }
        const grid = me.down('#parts');
        grid.setVisible(table);
        me.down('#whole').setVisible(mode === 'whole');
        const drive = me.up('pveQemuHDInputPanel');
        const nvme = drive.down('field[name=controller]')?.getValue() === 'nvme';
        me.sector = nvme
            ? Number(drive.down('field[name=nvme-logical_block_size]')?.getValue()) || 512
            : 512;
        me.mib = Number(drive.down('field[name=disksize]')?.getValue()) * 1024;
        me.problem = '';
        me.ranges = [];
        me.result = undefined;
        let preview = gettext('The new disk will be left blank.');
        const sizeText = (n) => Number(n.toFixed(3)) + ' MiB';
        try {
            if (mode !== 'off' && !me.disabled) {
                if (me.caps === undefined) {
                    throw new Error(gettext('Loading...'));
                }
                if (!me.caps?.fuse || (table && !me.caps.partition)) {
                    throw new Error(gettext('Disk initialization tools unavailable on this node.'));
                }
                if (
                    nvme &&
                    (drive.down('field[name=nvme-zoned]')?.getValue() ||
                        Number(drive.down('field[name=nvme-ms]')?.getValue()))
                ) {
                    throw new Error(
                        gettext('Preformatting is unavailable for ZNS and NVMe metadata.'),
                    );
                }
                if (table) {
                    if (!me.parts.length) {
                        throw new Error(gettext('Add a partition.'));
                    }
                    const { ranges, extended } = me.calculate(me.parts);
                    me.ranges = ranges;
                    const colors = ['#2980b9', '#28956b', '#a96922', '#8055ad'];
                    const pct = (n) => (100 * n) / me.mib + '%';
                    let used = 0;
                    preview = '<div style="background:#9995;height:16px;position:relative">';
                    ranges.forEach(({ from, to }, i) => {
                        used += to - from;
                        preview +=
                            '<span style="position:absolute;top:0;bottom:0;left:' +
                            pct(from) +
                            ';width:' +
                            pct(to - from) +
                            ';background:' +
                            colors[i % 4] +
                            '"></span>';
                    });
                    preview +=
                        '</div>' +
                        gettext('Unallocated and reserved') +
                        ' ' +
                        sizeText(me.mib - used);
                    if (extended) {
                        preview +=
                            '<br>' +
                            gettext('Extended partition') +
                            ' ' +
                            sizeText(extended.from) +
                            ' – ' +
                            sizeText(extended.to);
                    }
                    me.result = { mode, parts: me.parts };
                } else {
                    const fs = me.down('#fs').getValue();
                    const label = me.noLabel(fs) ? '' : me.down('#label').getValue();
                    me.checkFS({ fs, label }, me.mib);
                    me.result = { mode, fs, label };
                    preview = gettext(
                        'The file system will use the entire disk without a partition table.',
                    );
                }
                if (
                    (me.result.parts ?? [me.result]).some((p) =>
                        ['squashfs', 'erofs', 'cramfs'].includes(p.fs),
                    )
                ) {
                    preview +=
                        '<br>' + gettext('Read-only images include a directory and readme.txt.');
                }
            }
        } catch (err) {
            me.problem = err.message;
            preview = Ext.String.htmlEncode(me.problem);
        }
        if (table) {
            grid.getStore().setData(
                me.parts.map((p, i) => ({
                    ...p,
                    finish: p.end ?? '+' + p.size,
                    kind:
                        mode === 'gpt'
                            ? 'GPT'
                            : p.logical
                              ? gettext('Logical')
                              : gettext('Primary'),
                    sizeText: me.ranges[i] ? sizeText(me.ranges[i].to - me.ranges[i].from) : '',
                })),
            );
        }
        me.down('#preview').update(preview);
        field.validate();
    },

    encoded: function () {
        const me = this;
        if (me.disabled || !me.result || me.problem) {
            return undefined;
        }
        const bytes = new TextEncoder().encode(JSON.stringify(me.result));
        return btoa(String.fromCharCode(...bytes))
            .replace(/\+/g, '-')
            .replace(/\//g, '_')
            .replace(/=+$/, '');
    },
});
