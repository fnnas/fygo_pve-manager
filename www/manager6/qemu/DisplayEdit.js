Ext.define('PVE.qemu.MonitorSettings', {
    extend: 'Ext.form.FieldContainer',
    xtype: 'pveMonitorSettings',
    layout: 'anchor',
    defaults: { anchor: '100%', labelWidth: 155 },

    initComponent: function () {
        let me = this;
        let number = (name, fieldLabel, minValue, maxValue, emptyText, precision = 0) => ({
            xtype: 'numberfield',
            name,
            fieldLabel,
            minValue,
            maxValue,
            emptyText,
            allowDecimals: precision > 0,
            decimalPrecision: precision,
            allowExponential: false,
            submitEmptyText: false,
            hideTrigger: true,
        });
        me.items = [
            {
                xtype: 'checkbox',
                name: 'monitor',
                inputValue: '1',
                fieldLabel: gettext('Custom monitor'),
            },
            number('xres', gettext('Horizontal pixels'), 320, 8192, '1280'),
            number('yres', gettext('Vertical pixels'), 200, 8192, '800'),
            number('refresh', gettext('Refresh rate (Hz)'), 1, 500, '75', 3),
            {
                xtype: 'proxmoxKVComboBox',
                name: 'sizeMode',
                submitValue: false,
                fieldLabel: gettext('Physical size'),
                value: 'auto',
                comboItems: [
                    ['auto', gettext('Automatic') + ' (100 PPI)'],
                    ['diagonal', gettext('Diagonal (inches)')],
                    ['ppi', gettext('Pixel density (PPI)')],
                    ['mm', gettext('Width and height (mm)')],
                ],
            },
            number('diagonal', gettext('Diagonal (inches)'), 0.1, 150, '', 3),
            number('ppi', gettext('Pixel density (PPI)'), 1, 5000, '100', 3),
            number('width-mm', gettext('Width (mm)'), 10, 2559),
            number('height-mm', gettext('Height (mm)'), 10, 2559),
            { xtype: 'displayfield', itemId: 'summary', userCls: 'pmx-hint', submitValue: false },
        ];
        me.callParent();
        me.query('field[name]').forEach((field) => {
            me.mon(field, 'change', me.updateMonitor, me);
        });
    },

    updateMonitor: function () {
        let me = this;
        let panel = me.up('pveDisplayInputPanel');
        if (!panel || me.updating) {
            return;
        }
        me.updating = true;
        let field = (name) => me.down('[name=' + name + ']');
        let value = (name) => field(name).getValue();
        let type = panel.down('[name=type]').getValue() || '__default__';
        if (type === '__default__') {
            type = panel.down('[name=type]').category === 'aarch64' ? 'virtio' : 'std';
        }
        let qxl = /^qxl/.test(type);
        let supported = qxl || /^(std|secondary-vga|bochs-display|ati-vga|virtio.*)$/.test(type);
        let active = supported && value('monitor');
        let edid = active && !qxl;
        let mode = value('sizeMode');
        let show = (name, visible, required = false) => {
            let input = field(name);
            input.allowBlank = !required;
            input.setDisabled(!visible);
            input.setVisible(Boolean(visible));
        };
        show('monitor', supported);
        show('xres', active, Boolean(value('yres')));
        show('yres', active, Boolean(value('xres')));
        show('refresh', edid);
        show('sizeMode', edid);
        show('diagonal', edid && mode === 'diagonal', true);
        show('ppi', edid && mode === 'ppi', true);
        show('width-mm', edid && mode === 'mm', true);
        show('height-mm', edid && mode === 'mm', true);
        let x = value('xres') || 1280;
        let y = value('yres') || 800;
        let qxlMemory = 16;
        while (qxlMemory < 256 && qxlMemory * 1024 * 1024 < x * y * 4) {
            qxlMemory *= 2;
        }
        panel.getViewModel().set('qxlMemory', active && qxl ? qxlMemory : 16);
        let pixels = Math.hypot(x, y);
        let ppi = mode === 'diagonal' ? pixels / value('diagonal') : value('ppi');
        let mm = (px) => (mode === 'auto' ? Math.floor(px * 0.254) : Math.round((px * 25.4) / ppi));
        let w = mode === 'mm' ? value('width-mm') : mm(x);
        let h = mode === 'mm' ? value('height-mm') : mm(y);
        let inches =
            mode === 'mm' ? Math.hypot(w, h) / 25.4 : pixels / (mode === 'auto' ? 100 : ppi);
        let gcd = (a, b) => (b ? gcd(b, a % b) : a);
        let divisor = gcd(x, y);
        let lines = [x / divisor + '∶' + y / divisor];
        if (edid && w && h && inches && Number.isFinite(inches)) {
            lines.push(
                w +
                    ' × ' +
                    h +
                    ' mm · ' +
                    inches.toFixed(2) +
                    '″ · ' +
                    (pixels / inches).toFixed(2) +
                    ' PPI',
            );
        }
        let clock = Math.round(
            ((value('refresh') || 75) * (x + 160) * (y + Math.max(12, Math.floor(y / 32)))) / 10000,
        );
        let error;
        if (edid && /^(std|secondary-vga)$/.test(type) && x % 8) {
            error = gettext('VGA width must be a multiple of 8. Use VirtIO for other widths.');
        } else if (
            edid &&
            /^(ati-vga|bochs-display)$/.test(type) &&
            (x >= 4096 || y >= 4096 || clock >= 65536)
        ) {
            error = gettext('This mode requires DisplayID. Use VirtIO or reduce the refresh rate.');
        } else if (edid && (w < 10 || h < 10 || w > 2559 || h > 2559)) {
            error = gettext('Physical dimensions must be between 10 and 2559 mm.');
        }
        field('xres').validator = () => error || true;
        me.query('field[name]').forEach((input) => {
            if (!input.disabled) {
                input.validate();
            }
        });
        if (x > 5120 || y > 2160) {
            lines.push(gettext('VNC may crop the image beyond 5120 × 2160.'));
        }
        let memory = panel.down('[name=memory]').getValue();
        if (
            (qxl && memory && memory * 1024 * 1024 < x * y * 4) ||
            (/^(std|secondary-vga|bochs-display|ati-vga)$/.test(type) &&
                // Linux Bochs DRM may require two 32-bit framebuffers.
                x * y * 8 > (memory || 16) * 1024 * 1024)
        ) {
            lines.push(gettext('Increase video memory for this resolution.'));
        }
        lines.push(gettext('Preferred mode only. Shut down and start the VM to apply.'));
        me.down('#summary').setValue(lines.join('<br>'));
        me.down('#summary').setVisible(Boolean(active));
        me.updating = false;
    },
});

Ext.define('PVE.qemu.DisplayInputPanel', {
    extend: 'Proxmox.panel.InputPanel',
    xtype: 'pveDisplayInputPanel',
    onlineHelp: 'qm_display',

    initComponent: function () {
        let me = this;
        me.callParent();
        let monitor = me.down('pveMonitorSettings');
        for (let name of ['type', 'memory']) {
            me.mon(me.down('[name=' + name + ']'), 'change', monitor.updateMonitor, monitor);
        }
        monitor.updateMonitor();
    },

    onGetValues: function (values) {
        delete values.sizeMode;
        if (!values.monitor) {
            delete values.monitor;
        }
        // Subfields are replaced together in vga, not deleted as VM configuration keys.
        delete values.delete;
        if (/^(mdev|ramfb)$/.test(values.type)) {
            delete values.memory;
            delete values.clipboard;
        }
        let vhost = /^vhost-user-/.test(values.type);
        if (vhost) {
            delete values.memory;
        }
        if (values.type !== 'mdev' || values.gl) {
            delete values.gl;
        }
        if (!values.rendernode || !this.getViewModel().get('hasGL')) {
            delete values.rendernode;
        }
        if (values.type !== 'ati-vga' || values['ati-model'] === '__default__') {
            delete values['ati-model'];
        }
        let ret = PVE.Parser.printPropertyString(values, 'type');
        if (ret === '') {
            return { delete: 'vga' };
        }
        return { vga: ret };
    },

    viewModel: {
        data: {
            type: '__default__',
            qxlMemory: 16,
            clipboard: '__default__',
            gl: true,
        },
        formulas: {
            matchNonGUIOption: function (get) {
                return get('type').match(/^(serial\d|none|ramfb|mdev)$/);
            },
            isVFIO: (get) => get('type') === 'mdev',
            isRAMFB: (get) => get('type') === 'ramfb',
            isATI: (get) => get('type') === 'ati-vga',
            hasGLOption: (get) => get('isVFIO'),
            hasGL: (get) =>
                /^(virtio-(gl|gpu-gl-(pci|device))|vhost-user-(vga|gpu-pci))$/.test(get('type')) ||
                (get('hasGLOption') && get('gl')),
            memoryUnavailable: (get) =>
                get('matchNonGUIOption') || /^vhost-user-/.test(get('type')),
            memoryMaximum: (get) => (get('type') === 'bochs-display' ? 256 : 512),
            displayHint: (get) => PVE.Utils.kvm_vga_hints[get('type')] || '',
            memoryEmptyText: function (get) {
                let val = get('type');
                if (val === 'cirrus' || val === 'isa-cirrus-vga') {
                    return '4';
                } else if (val === 'isa-vga') {
                    return '8';
                } else if (/^qxl/.test(val)) {
                    return String(get('qxlMemory'));
                } else if (
                    val === 'std' ||
                    ['vmware', 'ati-vga', 'bochs-display', 'secondary-vga'].includes(val)
                ) {
                    return '16';
                } else if (val.match(/^virtio/)) {
                    return '256';
                } else if (get('memoryUnavailable')) {
                    return 'N/A';
                } else {
                    console.debug('unexpected display type', val);
                    return Proxmox.Utils.defaultText;
                }
            },
            isVNC: (get) => get('clipboard') === 'vnc',
            hideDefaultHint: (get) => get('isVNC') || get('matchNonGUIOption'),
            hideVNCHint: (get) => !get('isVNC') || get('matchNonGUIOption'),
        },
    },

    items: [
        {
            name: 'type',
            xtype: 'pveFilteredKVComboBox',
            value: '__default__',
            deleteEmpty: false,
            fieldLabel: gettext('Graphic card'),
            comboItems: Object.entries(PVE.Utils.kvm_vga_drivers),
            allowedValuesPerCategory: PVE.qemu.Architecture.allowedDisplays,
            category: 'x86_64',
            listeners: {
                change: function (field, type) {
                    field
                        .up('pveDisplayInputPanel')
                        ?.getViewModel()
                        .set('gl', type === 'mdev');
                },
            },
            validator: function (v) {
                let valid = Proxmox.form.KVComboBox.prototype.validator.call(this, v);
                if (valid !== true) {
                    return valid;
                }
                let cfg = this.up('proxmoxWindowEdit')?.vmconfig || {};
                let type = this.getValue();

                if (type?.match(/^serial\d+$/) && cfg[type] !== 'socket') {
                    let fmt = gettext("Serial interface '{0}' is not correctly configured.");
                    return Ext.String.format(fmt, type);
                }
                return PVE.qemu.Architecture.validateDisplay({ ...cfg, vga: type }, this.category);
            },
            bind: {
                value: '{type}',
            },
        },
        {
            xtype: 'proxmoxintegerfield',
            emptyText: Proxmox.Utils.defaultText,
            fieldLabel: gettext('Memory') + ' (MiB)',
            minValue: 4,
            maxValue: 512,
            step: 4,
            name: 'memory',
            validator: function (value) {
                let panel = this.up('pveDisplayInputPanel');
                let type = panel?.getViewModel().get('type');
                if (
                    value &&
                    /^(cirrus|isa-cirrus-vga)$/.test(type) &&
                    ![4, 8, 16].includes(Number(value))
                ) {
                    return gettext('Cirrus video memory must be 4, 8 or 16 MiB.');
                }
                if (
                    value &&
                    type === 'ati-vga' &&
                    panel.down('[name=ati-model]').getValue() === 'rv100' &&
                    Number(value) < 16
                ) {
                    return gettext('ATI RV100 requires at least 16 MiB video memory.');
                }
                return true;
            },
            bind: {
                emptyText: '{memoryEmptyText}',
                disabled: '{memoryUnavailable}',
                maxValue: '{memoryMaximum}',
            },
        },
        {
            xtype: 'proxmoxKVComboBox',
            name: 'ati-model',
            fieldLabel: gettext('ATI model'),
            value: '__default__',
            deleteEmpty: false,
            comboItems: [
                ['__default__', `${Proxmox.Utils.defaultText} (Rage 128 Pro)`],
                ['rage128p', 'Rage 128 Pro'],
                ['rv100', 'Radeon RV100'],
            ],
            listeners: {
                change: function (field) {
                    field.up('pveDisplayInputPanel')?.down('[name=memory]').validate();
                },
            },
            bind: { hidden: '{!isATI}', disabled: '{!isATI}' },
        },
        {
            xtype: 'displayfield',
            userCls: 'pmx-hint',
            bind: { value: '{displayHint}', hidden: '{!displayHint}' },
        },
        { xtype: 'pveMonitorSettings' },
    ],

    advancedItems: [
        {
            xtype: 'proxmoxcheckbox',
            name: 'gl',
            fieldLabel: 'OpenGL (EGL)',
            checked: true,
            uncheckedValue: 0,
            bind: {
                value: '{gl}',
                hidden: '{!hasGLOption}',
                disabled: '{!hasGLOption}',
            },
        },
        {
            xtype: 'textfield',
            name: 'rendernode',
            fieldLabel: gettext('DRM render node'),
            emptyText: gettext('Automatic'),
            submitEmptyText: false,
            regex: /^\/dev\/dri\/renderD[0-9]+$/,
            regexText: gettext('Use a host path such as /dev/dri/renderD128.'),
            bind: {
                hidden: '{!hasGL}',
                disabled: '{!hasGL}',
            },
        },
        {
            xtype: 'displayfield',
            userCls: 'pmx-hint',
            value: gettext(
                'Enable Console display on the graphics PCI device, then select Mediated/VFIO display here. Only selected graphics devices are exposed to VNC/SPICE. The host driver and vGPU profile must support a VFIO display interface; compute-only profiles cannot display a console.',
            ),
            bind: { hidden: '{!isVFIO}' },
        },
        {
            xtype: 'displayfield',
            userCls: 'pmx-hint',
            value: gettext(
                'OpenGL is enabled by default for DMA-BUF displays and needs a usable host DRM render node, libegl1 and libgl1. Leave the node empty for automatic selection; on multi-GPU hosts choose the node compatible with the vGPU. Disable OpenGL only for a CPU-accessible VFIO display region. A GPU passed through exclusively may not provide a host render node.',
            ),
            bind: { hidden: '{!isVFIO}' },
        },
        {
            xtype: 'displayfield',
            userCls: 'pmx-hint',
            value: gettext(
                'RAM framebuffer provides a simple UEFI display, not an accelerated GPU. It requires compatible UEFI firmware and a guest framebuffer driver. For vGPU boot graphics, use the RAMFB boot display switch on the PCI device instead. Shut down and start the VM after display changes.',
            ),
            bind: { hidden: '{!isRAMFB}' },
        },
        {
            xtype: 'proxmoxKVComboBox',
            name: 'clipboard',
            deleteEmpty: false,
            value: '__default__',
            fieldLabel: gettext('Clipboard'),
            comboItems: [
                ['__default__', Proxmox.Utils.defaultText],
                ['vnc', 'VNC'],
            ],
            bind: {
                value: '{clipboard}',
                disabled: '{matchNonGUIOption}',
            },
        },
        {
            xtype: 'displayfield',
            name: 'vncHint',
            userCls: 'pmx-hint',
            value:
                gettext(
                    'You cannot use the default SPICE clipboard if the VNC clipboard is selected.',
                ) +
                ' ' +
                gettext('VNC clipboard requires spice-tools installed in the Guest-VM.'),
            bind: {
                hidden: '{hideVNCHint}',
            },
        },
        {
            xtype: 'displayfield',
            name: 'vncMigration',
            userCls: 'pmx-hint',
            value: gettext(
                'You cannot live-migrate while using the VNC clipboard with machine versions older than 10.1.',
            ),
            bind: {
                hidden: '{hideVNCHint}',
            },
        },
        {
            xtype: 'displayfield',
            name: 'defaultHint',
            userCls: 'pmx-hint',
            value:
                gettext('This option depends on your display type.') +
                ' ' +
                gettext(
                    'If the display type uses SPICE you are able to use the default SPICE clipboard.',
                ),
            bind: {
                hidden: '{hideDefaultHint}',
            },
        },
    ],
});

Ext.define('PVE.qemu.DisplayEdit', {
    extend: 'Proxmox.window.Edit',

    vmconfig: undefined,

    subject: gettext('Display'),
    width: 600,

    items: [
        {
            xtype: 'pveDisplayInputPanel',
        },
    ],

    initComponent: function () {
        let me = this;

        me.callParent();

        me.load({
            success: function (response) {
                me.vmconfig = response.result.data;
                let vga = me.vmconfig.vga || '__default__';
                let values = PVE.Parser.parsePropertyString(vga, 'type');
                values.gl = PVE.Parser.parseBoolean(values.gl, true);
                me.down('[name=type]').setCategory(
                    PVE.qemu.Architecture.normalizeArchitecture(me.vmconfig.arch) ||
                        PVE.qemu.Architecture.normalizeArchitecture(me.arch) ||
                        PVE.qemu.Architecture.getNodeArchitecture(me.pveSelNode?.data.node),
                );
                values.monitor = PVE.Parser.parseBoolean(values.monitor, false);
                values.sizeMode = values.diagonal
                    ? 'diagonal'
                    : values.ppi
                      ? 'ppi'
                      : values['width-mm']
                        ? 'mm'
                        : 'auto';
                me.setValues(values);
                me.down('pveMonitorSettings').updateMonitor();
            },
        });
    },
});
