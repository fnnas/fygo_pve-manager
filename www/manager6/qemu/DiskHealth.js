Ext.define('PVE.qemu.DiskHealth', {
    extend: 'Ext.panel.Panel',
    alias: 'widget.pveDiskHealth',
    title: gettext('Health and SMART'),
    border: false,
    bodyPadding: 10,
    scrollable: true,
    maxHeight: 450,
    layout: 'anchor',
    defaults: { anchor: '100%', labelWidth: 215, submitValue: false },

    // The table is the single source of truth for both ATA editors.
    nativeRows: function () {
        return [
            [1, 3, 100, 100, 6, 0],
            [3, 3, 100, 100, 0, 16],
            [4, 2, 100, 100, 20, 100],
            [5, 3, 100, 100, 36, 0],
            [9, 3, 100, 100, 0, 1],
            [12, 3, 100, 100, 0, 0],
            [190, 3, 69, 69, 50, 0x1f1f001f],
        ];
    },

    parseRows: function (text) {
        const ids = new Set();
        const max = [254, 65535, 255, 255, 255, 281474976710655];
        return text.split('\n').filter((line) => line.trim()).map((line) => {
            const parts = line.trim().split(/[\s,]+/);
            if (parts.length !== 6 || parts.some((v, i) =>
                !/^(?:\d+|0x[\da-f]+)$/i.test(v) || Number(v) > max[i])) {
                throw new Error(gettext('Invalid SMART attribute'));
            }
            const id = Number(parts[0]);
            if (!id || ids.has(id) || ids.size >= 30) {
                throw new Error(gettext('Use up to 30 unique IDs from 1 to 254'));
            }
            ids.add(id);
            return parts.map(Number);
        });
    },

    getValues: () => ({}),

    attach: function (panel) {
        const me = this;
        me.editor = panel;
        me.ssd = panel.down('field[name=ssd]');
        me.ownerField = panel.lookup('nvmeOwner');
        me.busField = panel.bussel?.down('field[name=controller]');
        for (const field of [me.ownerField, me.busField, panel.down('field[name=deviceid]')]) {
            if (field) {
                me.mon(field, 'change', () => me.refreshBus());
            }
        }
        me.mon(me.ssd, 'change', (_field, checked) => {
            if (me.media && me.bus !== 'usbdisk' && !me.updating) {
                me.media.setValue(checked ? 'ssd' : 'auto');
            }
        });
        me.refreshBus();
    },

    refreshBus: function (encoded) {
        const me = this;
        const id = me.editor.bussel?.getConfId() || me.editor.confid || me.busField?.getValue() || '';
        const bus = id.replace(/\d+$/, '');
        const owner = me.ownerField?.getValue();
        const child = bus === 'nvme' && /^\d+$/.test(String(owner)) && 'nvme' + owner !== id;
        if (bus === me.bus && child === me.child && encoded === undefined) {
            return;
        }
        // Keep drafts local to this editor and separate incompatible protocols.
        if (encoded !== undefined || !me.busDrafts) {
            me.busDrafts = new Map();
        } else if (me.mode || me.enabledField) {
            const selected = (me.mode || me.enabledField).getValue();
            if (me.activeProfile()) {
                me.drafts.set(selected, me.profile());
            }
            me.busDrafts.set(me.bus, { selected, drafts: me.drafts });
        }
        me.bus = bus;
        me.child = child;
        const saved = child ? undefined : me.busDrafts.get(bus);
        const drafts = me.drafts = saved?.drafts || new Map();
        const data = encoded ? JSON.parse(atob(encoded.replace(/-/g, '+').replace(/_/g, '/')))
            : drafts.get(saved?.selected) || {};
        me.table = undefined;
        me.removeAll();
        me.media = undefined;
        me.mode = undefined;
        me.enabledField = undefined;
        me.fields = {};
        if (child || !/^(ide|sata|nvme|scsi|emmc|usbdisk)$/.test(bus) || PVE.Parser.parseBoolean(me.editor.drive?.scsiblock)) {
            me.add({ xtype: 'displayfield', value: child
                ? gettext('Edit health on the NVMe controller owner disk.')
                : gettext('This device has no emulated SMART interface.') });
            return;
        }
        const usb = bus === 'usbdisk';
        if (usb) {
            me.mode = me.add({
                xtype: 'proxmoxKVComboBox', fieldLabel: gettext('USB storage mode'),
                comboItems: [['none', gettext('USB flash drive')], ['scsi', gettext('SCSI health logs')],
                    ['sat', gettext('USB to SATA enclosure')]],
                value: saved?.selected ?? data.mode ?? 'none',
            });
        } else {
            me.enabledField = me.add({
                xtype: 'checkbox', fieldLabel: gettext('Customize health'), checked: saved?.selected ?? !!encoded,
            });
        }
        const toggle = me.mode || me.enabledField;
        const update = (profile) => {
            while (me.items.getCount() > 1) {
                me.remove(me.items.last());
            }
            me.fields = {};
            me.media = undefined;
            me.table = undefined;
            me.rpm = undefined;
            if (me.activeProfile()) {
                me.buildFields(profile);
            }
        };
        update(data);
        toggle.on('change', (_field, value, previous) => {
            if (previous && previous !== 'none') {
                drafts.set(previous, me.profile(previous));
            }
            update(drafts.get(value) || {});
        });
    },

    activeProfile: function () {
        return this.mode ? this.mode.getValue() !== 'none' : this.enabledField?.getValue();
    },

    buildFields: function (data) {
        const me = this;
        const protocol = me.mode?.getValue() || me.bus;
        const ata = ['ide', 'sata', 'sat'].includes(protocol);
        const rawMax = '281474976710655';
        const counterMax = '18446744073709551615';
        const note = (value) => me.add({ xtype: 'displayfield', value });
        const numeric = (key, label, maximum, initial = data[key]) => {
            const max = String(maximum);
            const field = me.add({
                xtype: 'textfield', itemId: key, fieldLabel: label, value: initial ?? '',
                emptyText: gettext('Device default'),
                validator: (v) => !v || (/^(0|[1-9][0-9]*)$/.test(v) &&
                    (v.length < max.length || (v.length === max.length && v <= max))) ||
                    gettext('Integer range') + ' 0 – ' + max,
            });
            me.fields[key] = field;
            return field;
        };
        note(gettext('Blank fields use device defaults. Entered counters stay fixed. Failure status does not cause I/O errors.'));
        if (ata || protocol === 'scsi') {
            const rpm = Number(data.rpm || 0);
            me.media = me.add({
                xtype: 'proxmoxKVComboBox', fieldLabel: gettext('Media type'),
                comboItems: [['auto', gettext('Unspecified')], ['hdd', gettext('Mechanical disk')],
                    ['ssd', 'SSD']],
                value: rpm > 1 ? 'hdd' : rpm === 1 || (!me.mode && me.ssd.getValue()) ? 'ssd' : 'auto',
            });
            me.rpm = me.add({
                xtype: 'combo', fieldLabel: gettext('Rotation speed (RPM)'),
                store: ['5400', '5900', '7200', '10000', '15000'], queryMode: 'local',
                allowBlank: false, value: String(rpm > 1 ? rpm : 7200),
                validator: (v) => (/^[1-9]\d+$/.test(v) && +v >= 1025 && +v <= 65534) || '1025 – 65534',
            });
            const update = () => {
                const media = me.media.getValue();
                me.rpm.setVisible(media === 'hdd');
                me.rpm.setDisabled(media !== 'hdd');
                if (!me.mode) {
                    me.updating = true;
                    me.ssd.setValue(media === 'ssd');
                    me.updating = false;
                }
            };
            me.media.on('change', update);
            update();
            note(gettext('HDD lifetime is vendor specific and may be ignored. Media or RPM changes may require a cold start.'));
            numeric('failed', gettext('Failure status (0/1)'), 1);
        }
        if (ata) {
            me.buildAta(data, numeric, note, rawMax);
            return;
        }
        const emmc = protocol === 'emmc';
        const health = numeric('health', gettext('Remaining health (%)'), 100,
            !emmc && data.used !== undefined && +data.used <= 100 ? 100 - data.used : '');
        const preview = note('');
        if (emmc) {
            const a = numeric('lifeA', 'EXT_CSD 268 · A', 11);
            const b = numeric('lifeB', 'EXT_CSD 269 · B', 11);
            numeric('eol', 'EXT_CSD 267 · PRE_EOL_INFO', 3);
            const display = () => preview.setValue('EXT_CSD A / B = ' +
                [a, b].map((f) => f.getValue() || '0').join(' / '));
            let converting = false;
            health.on('change', (_f, v) => {
                if (converting || !health.isValid()) {
                    return;
                }
                converting = true;
                const level = v === '' ? '' : Math.min(11, Math.floor((100 - Number(v)) / 10) + 1);
                a.setValue(level);
                b.setValue(level);
                converting = false;
            });
            const manual = () => {
                if (!converting) {
                    converting = true;
                    health.setValue('');
                    converting = false;
                }
                display();
            };
            a.on('change', manual);
            b.on('change', manual);
            display();
            note(gettext('Life A/B: 0 unknown, 1–10 wear bands, 11 exceeded. PRE_EOL: 0 unknown, 1 normal, 2 warning, 3 urgent. Linux may cache EXT_CSD. Read again with mmc extcsd read.'));
            return;
        }
        const used = numeric('used', gettext('Percentage used'), 255);
        const display = () => preview.setValue(gettext('Percentage used') + ' = ' +
            (used.getValue() === '' ? gettext('Device default') : used.getValue() + '%'));
        let syncing = false;
        const sync = (other) => (_field, value) => {
            if (!syncing && _field.isValid()) {
                syncing = true;
                other.setValue(value === '' || +value > 100 ? '' : 100 - Number(value));
                syncing = false;
            }
            display();
        };
        used.on('change', sync(health));
        health.on('change', sync(used));
        display();
        numeric('temp', gettext('Temperature (°C)'), protocol === 'scsi' ? 254 : 65262);
        if (protocol === 'scsi') {
            numeric('starts', gettext('Start/stop count'), 4294967295);
            numeric('loads', gettext('Load cycles'), 4294967295);
            numeric('readErrors', gettext('Uncorrected reads'), counterMax);
            numeric('writeErrors', gettext('Uncorrected writes'), counterMax);
        } else {
            numeric('warning', gettext('Critical warning mask'), 255);
            numeric('spare', gettext('Available spare (%)'), 100);
            numeric('threshold', gettext('Spare threshold (%)'), 100);
            for (const [key, label] of Object.entries({
                read: gettext('Data units read (512000 B)'), written: gettext('Data units written (512000 B)'),
                reads: gettext('Read commands'), writes: gettext('Write commands'),
                busy: gettext('Controller busy minutes'), cycles: gettext('Power cycles'),
                hours: gettext('Power-on hours'), unsafe: gettext('Unsafe shutdowns'),
                errors: gettext('Media errors'), entries: gettext('Error log entries'),
            })) {
                numeric(key, label, counterMax);
            }
        }
    },

    buildAta: function (data, numeric, note, rawMax) {
        const me = this;
        const fields = new Map();
        const add = (id, label, max = rawMax) => {
            const field = numeric('ata' + id, label, max, '');
            fields.set(id, field);
            field.on('change', () => updateRow(id));
        };
        add(231, gettext('Remaining health (%)'), 100);
        const preview = note('');
        add(194, gettext('Temperature (°C)'), 255);
        add('min', gettext('Minimum temperature'), 255);
        add('max', gettext('Maximum temperature'), 255);
        add(9, gettext('Power-on hours'));
        add(12, gettext('Power cycles'));
        add(5, gettext('Reallocated sectors'));
        add(196, gettext('Reallocation events'));
        add(197, gettext('Pending sectors'));
        add(198, gettext('Offline uncorrectable'));
        add(199, gettext('CRC errors'));
        add(1, gettext('Raw read errors'));
        add(3, gettext('Spin-up time (ms)'));
        add(4, gettext('Start/stop count'));
        add(7, gettext('Seek errors'));
        add(10, gettext('Spin retries'));
        add(193, gettext('Load cycles'));
        add(177, gettext('Wear leveling count'));
        add(179, gettext('Used reserve blocks'));
        add(181, gettext('Program failures'));
        add(182, gettext('Erase failures'));
        add(173, gettext('Erase count'));
        add(233, gettext('NAND writes'));
        add(241, gettext('Total LBAs written'));
        add(242, gettext('Total LBAs read'));
        note(gettext('Advanced ATA SMART — one row per attribute: ID, flags, current, worst, threshold, raw. Decimal or 0x hex. Removing a row removes the attribute.'));
        const format = (rows) => rows.map((row) => row.join(' ')).join('\n');
        let syncing = false;
        const updateRow = (key) => {
            if (syncing || !me.table.isValid() || !fields.get(key).isValid()) {
                return;
            }
            const rows = me.parseRows(me.table.getValue());
            const id = typeof key === 'number' ? key : 194;
            const index = rows.findIndex((r) => r[0] === id);
            let value = fields.get(id).getValue();
            const row = rows[index] || [id, 2, 100, 100, 0, 0];
            if (id === 194) {
                // Replace only the selected byte. Bitwise JS operators truncate to 32 bits.
                const scale = { min: 65536, max: 16777216 }[key] || 1;
                const current = Math.floor(row[5] / scale) % 256;
                const raw = row[5] + (Number(fields.get(key).getValue()) - current) * scale;
                value = raw || [194, 'min', 'max'].some((k) => fields.get(k).getValue() !== '')
                    ? raw : '';
            }
            if (value === '') {
                const original = me.nativeRows().find((r) => r[0] === id);
                if (index >= 0) {
                    if (original) {
                        row[5] = original[5];
                    } else {
                        rows.splice(index, 1);
                    }
                }
            } else {
                row[5] = Number(value);
                if (id === 231) {
                    row[2] = Math.max(1, row[5]);
                    row[3] = Math.min(row[2], row[3]);
                }
                if (index < 0) {
                    rows.push(row);
                }
            }
            syncing = true;
            me.table.setValue(format(rows));
            syncing = false;
            preview.setValue('SMART 231 = ' + (fields.get(231).getValue() || '—'));
        };
        const sync = () => {
            if (syncing || !me.table.isValid()) {
                return;
            }
            syncing = true;
            const rows = me.parseRows(me.table.getValue());
            for (const [key, field] of fields) {
                const id = typeof key === 'number' ? key : 194;
                const row = rows.find((r) => r[0] === id);
                const raw = row?.[5];
                const shift = { min: 16, max: 24 }[key] || 0;
                field.setValue(!row ? '' : id === 194 ? (raw >>> shift) & 255 :
                    id === 231 && raw > 100 ? '' : raw);
            }
            preview.setValue('SMART 231 = ' + (fields.get(231).getValue() || '—'));
            syncing = false;
        };
        me.table = me.add({
            xtype: 'textarea', height: 180, value: data.tableText ?? format(data.attrs || me.nativeRows()),
            validator: (value) => {
                try {
                    me.parseRows(value);
                    return true;
                } catch (error) {
                    return error.message;
                }
            },
        });
        me.table.on('change', sync);
        sync();
    },

    profile: function (mode) {
        const me = this;
        const result = {};
        if (me.mode) {
            result.mode = mode ?? me.mode.getValue();
        }
        if (me.media) {
            const media = me.media.getValue();
            result.rpm = media === 'hdd' ? me.rpm.getRawValue() : media === 'ssd' ? '1' : '0';
        }
        for (const [key, field] of Object.entries(me.fields)) {
            if (key !== 'health' && !key.startsWith('ata') && field.getValue() !== '') {
                result[key] = field.getValue();
            }
        }
        if (me.table) {
            result.tableText = me.table.getValue();
        }
        return result;
    },

    encoded: function () {
        if (!this.activeProfile()) {
            return undefined;
        }
        const result = this.profile();
        if (this.table) {
            result.attrs = this.parseRows(result.tableText);
            delete result.tableText;
        }
        return btoa(JSON.stringify(result)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    },
});
