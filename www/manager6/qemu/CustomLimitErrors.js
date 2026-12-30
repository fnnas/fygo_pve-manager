// PVE sends limits either as field errors or as a flattened worker status.
// Keep the REST protocol and downloadable task logs in their original language.
(() => {
    const enabled = ['zh_CN', 'zh_TW'].includes(Proxmox.defaultLang);
    // Generic schema errors belong to this editor only. Other forms share some field names.
    Ext.define('PVE.qemu.CustomLimitErrors', {
        singleton: true,
        ruleError: function (res) {
            if (!enabled || !Ext.isObject(res.result?.errors)) {
                return res.htmlStatus;
            }
            const labels = {
                subject: gettext('User/Group'),
                digest: gettext('Policy revision'),
                enabled: gettext('Enabled'),
                comment: gettext('Comment'),
                'vmid-range': gettext('VMID ranges'),
                'max-memory': gettext('Memory') + ' (MiB)',
                'max-vcpus': gettext('Total threads'),
                'max-disk-bytes': gettext('Total disk size') + ' (B)',
                'pci-mappings': 'PCI',
                'usb-mappings': 'USB',
                'allow-pci': Ext.String.format(gettext('Allow mapped {0} devices'), 'PCI'),
                'allow-usb': Ext.String.format(gettext('Allow mapped {0} devices'), 'USB'),
            };
            const errors = {};
            for (const [key, value] of Object.entries(res.result.errors)) {
                errors[labels[key] ?? key] = String(value)
                    .replace(/^value must have a minimum value of (\d+)$/, (_, n) =>
                        Ext.String.format(gettext('Enter a value of at least {0}.'), n),
                    )
                    .replace(/^value may only be (\d+) characters long$/, (_, n) =>
                        Ext.String.format(gettext('Enter at most {0} characters.'), n),
                    )
                    .replace(
                        /^property is missing and it is not optional$/,
                        gettext('This field is required'),
                    )
                    .replace(/^type check \('integer'\) failed.*$/, gettext('Enter an integer.'))
                    .replace(
                        /^(?:type check .*failed.*|value does not match the regex pattern)$/,
                        gettext('Invalid rule value'),
                    );
            }
            return Proxmox.Utils.extractRequestError(
                { ...res.result, message: gettext('Custom limit validation failed'), errors },
                true,
            );
        },
    });

    if (!enabled) {
        return;
    }

    const format = Ext.String.format;
    const title = gettext('Custom limit validation failed');
    const actions = {
        update: gettext('Failed to update VM {0}'),
        create: gettext('Failed to create VM {0}'),
        restore: gettext('Failed to restore VM {0}'),
        clone: gettext('Failed to clone VM {0}'),
        start: gettext('Failed to start VM {0}'),
    };
    const fields = {
        memory: gettext('Memory'),
        disk: gettext('Total disk size'),
        cores: gettext('Total threads'),
        sockets: gettext('CPU sockets'),
        smp: gettext('Total threads'),
        vcpus: gettext('Online vCPUs'),
        vmid: gettext('Virtual machine ID'),
    };
    const messages = new Map([
        [
            'Device mapping is not allowed by group policy',
            gettext('Device mapping is not allowed by group policy'),
        ],
        [
            'Only changes reducing group policy violations are allowed',
            gettext('Only changes reducing group policy violations are allowed'),
        ],
        ['VMID outside allowed ranges', gettext('VMID outside allowed ranges')],
        ['No free VMID in allowed ranges', gettext('No free VMID in allowed ranges')],
        ['missing VMID range', gettext('missing VMID range')],
        ['invalid group policy version', gettext('invalid group policy version')],
        ['policies changed, reload first', gettext('policies changed, reload first')],
        [
            'Use a VMA or PBS backup to restore a VM subject to custom limits.',
            gettext('Use a VMA or PBS backup to restore a VM subject to custom limits.'),
        ],
    ]);

    // Use exact binary units so that even one byte over the limit stays visible.
    const capacity = (bytes) => {
        let remaining = BigInt(bytes);
        const parts = [];
        for (const [scale, unit] of [
            [1073741824n, 'GiB'],
            [1048576n, 'MiB'],
            [1024n, 'KiB'],
            [1n, 'B'],
        ]) {
            if (remaining >= scale) {
                parts.push(String(remaining / scale) + ' ' + unit);
                remaining %= scale;
            }
        }
        return parts.join(' ') || '0 B';
    };

    const translate = (text) => {
        if (
            typeof text !== 'string' ||
            !/group policy|VMID|mapping ID|policies changed|unknown subject|cannot determine (?:virtual|allocation) size|unknown backup size|custom limits/i.test(
                text,
            )
        ) {
            return text;
        }
        let line = text
            .trim()
            .replace(
                /(?:(?:disk|memory|cores|vcpus|sockets|smp):\s*)?Group policy max-(memory|disk-bytes|vcpus):\s*(\d+) exceeds (\d+)/g,
                (match, kind, value, limit) => {
                    if (kind === 'disk-bytes') {
                        return (
                            '\n' +
                            format(
                                gettext('Total disk size {0} exceeds the limit of {1}.'),
                                capacity(value),
                                capacity(limit),
                            )
                        );
                    }
                    const pattern =
                        kind === 'memory'
                            ? gettext('Memory of {0} MiB exceeds the limit of {1} MiB.')
                            : gettext('The total of {0} threads exceeds the limit of {1}.');
                    return '\n' + format(pattern, value, limit);
                },
            );
        // A storage ID such as fast-disk:... can look like a field name.
        // Split only field prefixes followed by a policy rejection, before localizing it.
        line = line.replace(
            /(?:^|\s+)(hostpci\d+|usb\d+|vmid|memory|cores|vcpus|sockets|smp|disk):\s*(?=Device mapping is not allowed by group policy|Only changes reducing group policy violations are allowed|VMID outside allowed ranges|No free VMID in allowed ranges)/g,
            (_, key) => '\n' + (fields[key] ?? key) + ' · ',
        );
        for (const [source, localized] of messages) {
            if (line.includes(source)) {
                line = line.replaceAll(source, () => localized);
            }
        }
        line = line
            .replace(
                /(^|TASK ERROR:\s*)unknown subject$/,
                (_, prefix) => prefix + gettext('unknown subject'),
            )
            .replace(/VM (\d+) outside group policy/g, (_, id) =>
                format(gettext('VM {0} is outside the allowed ranges.'), id),
            )
            .replace(/invalid VMID range '([^']*)'/g, (_, value) =>
                format(gettext('Invalid VMID range {0}'), value),
            )
            .replace(/invalid (pci|usb) mapping ID/g, (_, type) =>
                format(gettext('Invalid {0} mapping ID'), type.toUpperCase()),
            )
            .replace(/cannot determine virtual size of '([^']+)'/g, (_, vol) =>
                format(gettext('Cannot determine the virtual size of {0}.'), vol),
            )
            .replace(/cannot determine allocation size of '([^']+)'/g, (_, key) =>
                format(gettext('Cannot determine the allocation size of {0}.'), key),
            )
            .replace(/cannot parse '([^']+)' for group policy/g, (_, key) =>
                format(gettext('Cannot parse {0} for quota calculation.'), key),
            )
            .replace(/unknown backup size for '([^']+)'/g, (_, key) =>
                format(gettext('Unknown backup size for {0}.'), key),
            );
        if (line === text.trim()) {
            return text;
        }
        return line
            .replace(/clone failed:\s*/gi, () => gettext('Clone failed') + '\n')
            .replace(/start failed:\s*/gi, () => gettext('Start failed') + '\n')
            .replace(/TASK ERROR:\s*/g, () => gettext('Task failed') + ' · ')
            .replace(
                /(?:failed|unable) to (update|create|restore|clone|start) VM (\d+)\s*[:-]\s*/gi,
                (_, action, id) => format(actions[action.toLowerCase()], id) + '\n',
            )
            .replace(
                /(?:400\s+)?Parameter verification failed\.?\s*/gi,
                (s) => title + (s.startsWith('400') ? ' (400)' : '') + '\n',
            )
            .replace(
                /(?:403\s+)?Permission check failed\s*\(/g,
                (s) => gettext('Permission denied') + (s.startsWith('403') ? ' (403) ' : ' ') + '(',
            )
            .replace(/\s*\n\s*/g, '\n')
            .trim();
    };

    const utils = Proxmox.Utils;
    const extract = utils.extractRequestError;
    utils.extractRequestError = function (result, verbose) {
        if (!result || result.success) {
            return extract.apply(this, arguments);
        }
        const message = translate(result.message);
        const errors = Ext.isObject(result.errors) ? Object.entries(result.errors) : [];
        const details = errors.map(([key, value]) => [key, translate(value)]);
        if (message === result.message && details.every(([, value], i) => value === errors[i][1])) {
            return extract.apply(this, arguments);
        }
        const heading =
            !message || /^Parameter verification failed\.?$/i.test(message.trim())
                ? title
                : message.trim();
        const lines = heading.split('\n');
        if (result.status) {
            lines[0] += ' (' + result.status + ')';
        }
        if (verbose) {
            for (const [key, value] of details) {
                const quota = String(result.errors[key]).startsWith('Group policy max-');
                const label = fields[key] ?? key;
                lines.push(quota ? value : label + ' · ' + value);
            }
        }
        return lines.map((line) => Ext.htmlEncode(line)).join('<br>');
    };

    // Field tooltips are rendered separately from the request failure dialog.
    Ext.define('PVE.overrides.CustomLimitForm', {
        override: 'Ext.form.Basic',
        markInvalid: function (errors) {
            if (Ext.isObject(errors) && !errors.isMixedCollection && !errors.isErrors) {
                for (const [key, value] of Object.entries(errors)) {
                    const localized = translate(value);
                    if (localized !== value) {
                        errors = { ...errors, [key]: Ext.htmlEncode(localized) };
                    }
                }
            }
            return this.callParent([errors]);
        },
    });

    const taskStatus = utils.format_task_status;
    utils.format_task_status = function (status) {
        const localized = translate(status);
        return localized === status
            ? taskStatus.apply(this, arguments)
            : taskStatus.call(this, localized.replaceAll('\n', ' · '));
    };

    // TaskProgress passes a literal English title and an already encoded exit status.
    Ext.define('PVE.overrides.CustomLimitMessage', {
        override: 'Ext.window.MessageBox',
        show: function (config) {
            if (
                config?.title === 'Task failed' &&
                String(config.message ?? config.msg).includes(title)
            ) {
                return this.callParent([{ ...config, title: gettext('Task failed') }]);
            }
            return this.callParent(arguments);
        },
    });

    // Task progress and the viewer use a key/value store instead of the grid renderer.
    Ext.define('PVE.overrides.CustomLimitTaskStatus', {
        override: 'Proxmox.data.ObjectStore',
        constructor: function (config) {
            this.callParent(arguments);
            if (/\/tasks\/[^/]+\/status$/.test(config?.url)) {
                this.on(
                    'load',
                    (store) => {
                        const record = store.getById('exitstatus');
                        const status = record?.get('value');
                        const localized = translate(status);
                        if (localized !== status) {
                            const reason = localized.replaceAll('\n', ' · ');
                            record.set(
                                'value',
                                reason.includes(title) ? reason : title + ' · ' + reason,
                                { dirty: false },
                            );
                        }
                    },
                    this,
                    { priority: 100 },
                );
            }
        },
    });

    Ext.define('PVE.overrides.CustomLimitTaskLog', {
        override: 'Proxmox.panel.LogView',
        initComponent: function () {
            this.callParent();
            if (!/\/tasks\/[^/]+\/log$/.test(this.url)) {
                return;
            }
            const controller = this.getController();
            if (!controller?.updateView) {
                return;
            }
            const render = controller.updateView;
            controller.updateView = function (lines, first, total) {
                // LogView counts one row per source line and receives HTML-encoded text.
                const translated = lines.map((line) => {
                    if (!line.startsWith('TASK ERROR:')) {
                        return line;
                    }
                    const raw = Ext.htmlDecode(line);
                    const localized = translate(raw);
                    return localized === raw
                        ? line
                        : Ext.htmlEncode(localized.replaceAll('\n', ' · '));
                });
                return render.call(this, translated, first, total);
            };
        },
    });
})();
