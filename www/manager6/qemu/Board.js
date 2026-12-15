Ext.define('PVE.qemu.Board', {
    singleton: true,
    profiles: Object.create(null),
    requests: Object.create(null),
    loadedAt: Object.create(null),

    validateECFanSpeed(value) {
        return Number(value) > 0 && Number(value) < 33 ? gettext('Use 0 RPM or at least 33 RPM.') : true;
    },

    validateFanSpeed(value) {
        const rpm = Number(value);
        return rpm > 0 && rpm < 10 ? gettext('Use 0 RPM or at least 10 RPM.') : true;
    },

    encode(text) {
        const bytes = new TextEncoder().encode(text);
        return btoa(String.fromCharCode(...bytes));
    },

    decode(value) {
        return new TextDecoder().decode(Uint8Array.from(atob(value), (c) => c.charCodeAt(0)));
    },

    remember(entries, node) {
        const profiles = Object.create(null);
        for (const entry of entries) {
            if (entry.type === 'custom' && entry.profile) {
                profiles[entry.id] = entry.profile;
            }
        }
        this.profiles[node] = profiles;
        this.loadedAt[node] = Date.now();
    },

    load(node, callback) {
        if (!node || Date.now() - this.loadedAt[node] < 30000) {
            callback();
            return;
        }
        if (this.requests[node]) {
            this.requests[node].push(callback);
            return;
        }
        const previous = this.profiles[node];
        this.requests[node] = [callback];
        Proxmox.Utils.API2Request({
            url: '/nodes/' + encodeURIComponent(node) + '/capabilities/qemu/machines',
            method: 'GET',
            params: { arch: 'x86_64' },
            callback: (opts, success, response) => {
                const callbacks = this.requests[node];
                delete this.requests[node];
                // A newer selector response may already have refreshed this node.
                if (this.profiles[node] === previous) {
                    if (success) {
                        this.remember(response.result.data, node);
                    } else {
                        delete this.profiles[node];
                        delete this.loadedAt[node];
                    }
                }
                for (const fn of callbacks) {
                    fn();
                }
            },
        });
    },

    profile(config) {
        const id = PVE.Parser.parsePropertyString(config.machine, 'type')?.type;
        const key = id?.replace(/\+pve0$/, '');
        if (!key) {
            return undefined;
        }
        if (config.nodename) {
            return this.profiles[config.nodename]?.[key];
        }
        const matches = Object.values(this.profiles).map((entries) => entries[key]).filter(Boolean);
        return matches.every((p) => JSON.stringify(p) === JSON.stringify(matches[0])) ? matches[0] : undefined;
    },

    defaults(config) {
        const profile = this.profile(config);
        return { ...profile?.smbios };
    },

    extras(config) {
        return config.components ? JSON.parse(this.decode(config.components)) : [];
    },

    devices(config) {
        const fixed = this.profile(config)?.devices ?? [];
        return [...fixed.map((d) => ({ ...d, fixed: true })), ...this.extras(config).map((d) => ({ ...d, fixed: false }))];
    },

    storagePorts(config, current, wizard) {
        const devices = this.devices(config);
        const used = new Set();
        const tablet = this.profile(config)?.tablet;
        if (tablet && !['0', 'off', 'false'].includes(String(config.tablet))) {
            used.add(tablet.bus + ':' + tablet.port);
        }
        for (const d of devices.filter((x) => x.type === 'fnoscheck')) {
            used.add(d.bus + ':' + d.port);
        }
        for (const [key, value] of Object.entries(config)) {
            if (!value || key === current || !/^(nvme|usbdisk)\d+$/.test(key)) {
                continue;
            }
            const panel = wizard?.getComponent(value);
            const drive = panel ? {
                'usb-port': panel.lookup('usbPort')?.getValue(),
                'nvme-slot': panel.lookup('boardSlot')?.getValue(),
                'nvme-controller': panel.lookup('nvmeOwner')?.getValue(),
                'nvme-dock': panel.lookup('nvmeDock')?.getValue(),
            } : PVE.Parser.parseQemuDrive(key, value);
            if (panel) {
                for (const prop of Object.keys(drive)) {
                    if (Ext.isEmpty(drive[prop]) || drive[prop] === '__default__' || drive[prop] === 'auto') {
                        delete drive[prop];
                    }
                }
            }
            if (key.startsWith('usbdisk')) {
                used.add(drive?.['usb-port'] ?? 'usbdisk-xhci:' + (Number(key.slice(7)) + 1));
            } else if (!drive?.['nvme-dock'] && (drive?.['nvme-controller'] === undefined ||
                String(drive['nvme-controller']) === key.slice(4))) {
                used.add('nvme' + (drive?.['nvme-slot'] ?? key.slice(4)));
            }
        }
        const nvme = devices.filter((d) => ['root-port', 'xio3130-downstream'].includes(d.type) && /^nvme\d+$/.test(d.slot)
            && !used.has(d.slot)).map((d) => [d.slot.slice(4), d.slot + ' · PCIe ' + d.addr]);
        const usb = [];
        for (const id of ['usbdisk-xhci', ...devices.filter((d) => d.type === 'qemu-xhci').map((d) => d.id)]) {
            const count = id === 'usbdisk-xhci' ? 8 : 4;
            for (let port = 1; port <= count; port++) {
                const key = id + ':' + port;
                if (!used.has(key)) {
                    usb.push([key, id + ' · ' + gettext('Port') + ' ' + port]);
                }
            }
        }
        return { usb, nvme };
    },

    wizardCDs(config) {
        const layout = PVE.qemu.Architecture;
        const install = layout.defaultCDDrive[config.arch] ?? layout.defaultCDDrive.x86_64;
        const driver = layout.defaultDriverCDDrive[config.arch] ?? layout.defaultDriverCDDrive.x86_64;
        if (config.arch !== 'x86_64' || !this.profile(config)) {
            return [install.join(''), driver.join('')];
        }
        // Keep the first physical port available for the system disk on small boards.
        const ports = this.sata(config).map((port) => 'sata' + port.index);
        const primary = ports.includes(install.join('')) ? install.join('') : ports[1] ?? 'scsi2';
        return [primary, ports.find((id) => id !== primary) ?? 'scsi3'];
    },

    freeSataPorts(config, count) {
        const used = new Set(this.sata(config).map((port) => port.index));
        const free = [];
        for (let i = 0; i < PVE.Utils.diskControllerMaxIDs.sata && free.length < count; i++) {
            if (!used.has(i) && !config['sata' + i]) {
                free.push(i);
            }
        }
        return free;
    },

    sata(config) {
        const board = this.profile(config);
        const controllers = this.devices(config).filter((d) => ['asmedia1062', 'pcie-ahci'].includes(d.type));
        if (board?.nativeSata) {
            controllers.unshift({ id: 'ich9', ports: [0, 1, 2, 3, 4, 5] });
        } else if (!board) {
            controllers.unshift({ id: 'ahci0', ports: [0, 1, 2, 3, 4, 5] });
        }
        const ports = controllers.flatMap((d) => d.ports.map((index, port) => ({
            id: d.id, index, port,
            name: d.id === 'ahci0' || d.id === 'ich9' ? 'AHCI' : (d.type === 'pcie-ahci' ? 'PCIe AHCI' : 'ASM1062') + ' · ' + d.id,
            drive: config['sata' + index] ? 'sata' + index : undefined,
        }))).sort((a, b) => a.index - b.index);
        if (board?.base === 'q35') {
            for (let i = 0; i < 4; i++) {
                const free = ports.find((p) => !p.drive);
                if (free && config['ide' + i]) {
                    free.drive = 'ide' + i;
                }
            }
        }
        return ports;
    },

    // Keep the physical selection and the single PVE drive key synchronized.
    refresh(selector, preferred, controller) {
        if (selector.updatingBoard || !selector.items) {
            return;
        }
        const bus = selector.getComponent('controller');
        const number = selector.getComponent('deviceid');
        const ctrl = selector.getComponent('physical');
        const slot = selector.getComponent('port');
        if (!slot || !bus || !number || !ctrl) {
            return;
        }
        selector.updatingBoard = true;
        try {
            const config = { ...selector.vmconfig, nodename: selector.nodename ?? selector.vmconfig.nodename };
            const ports = this.sata(config);
            if (bus.getValue() === 'sata') {
                number.setMaxValue(PVE.Utils.diskControllerMaxIDs.sata - 1);
            }
            const active = bus.getValue() === 'sata' && !!(this.profile(config) || config.components);
            number.setHidden(active);
            for (const field of [ctrl, slot]) {
                field.setHidden(!active);
                field.setDisabled(!active);
            }
            if (!active) {
                return;
            }
            const ids = [...new Set(ports.map((p) => p.id))];
            const available = ports.filter((p) => !p.drive && (!controller || controller === p.id));
            const selected = available.find((p) => p.index === preferred) ?? available[0];
            const id = controller ?? selected?.id;
            ctrl.setComboItems(ids.map((key) => {
                const group = ports.filter((p) => p.id === key);
                const count = group.filter((p) => !p.drive).length;
                return [key, group[0].name + ' · ' + count + '/' + group.length];
            }));
            ctrl.setValue(id ?? null);
            slot.setComboItems(ports.filter((p) => p.id === id && !p.drive).map((p) => [
                String(p.index), gettext('Port') + ' ' + (p.port + 1) + ' · SATA ' + p.index,
            ]));
            slot.setValue(selected ? String(selected.index) : null);
            number.setValue(selected?.index ?? null);
            slot.validate();
        } finally {
            selector.updatingBoard = false;
        }
    },

    hardware(view, store) {
        const config = { nodename: view.pveSelNode.data.node };
        store.each(({ data }) => {
            if (!data.delete) {
                config[data.key] = data.pending ?? data.value;
            }
        });
        view.boardConfig = config;
        const rows = view.rows;
        for (const [key, original] of Object.entries(view.originalBoardRows ?? {})) {
            rows[key] = original;
        }
        view.originalBoardRows = {};
        const ports = this.sata(config);
        let order = 0;
        const add = (key, header, value, fn, icon) => {
            rows[key] = {
                group: 10, order: ++order, header: Ext.htmlEncode(header),
                iconCls: icon, never_delete: true, boardAction: fn, editor: !!fn,
            };
            store.add({ key, value });
        };
        const free = this.storagePorts(config);
        const devices = this.devices(config);
        if (this.profile(config)?.nativeSata) {
            devices.unshift({ id: 'ich9', type: 'ich9', fixed: true });
        }
        for (const d of devices) {
            const lock = d.fixed ? ' 🔒' : '';
            const label = {
                asmedia1062: 'ASM1062', 'pcie-ahci': 'PCIe AHCI', ich9: 'ICH9 AHCI',
                it5570: 'Super I/O · IT5570',
                'x3130-upstream': 'PCIe Switch · Upstream',
                'xio3130-downstream': 'PCIe Switch · Downstream',
                'it8613e-superio': 'Super I/O · IT8613E',
                'qemu-xhci': 'USB xHCI',
                fnoscheck: 'fnoscheck.sh',
                'root-port': d.model ?? 'PCIe Root Port',
                gpio: 'GPIO', rtc: 'RTC', pm1: 'PM1',
            }[d.type];
            const address = typeof d.addr === 'number' ? '0x' + d.addr.toString(16) : d.addr;
            const info = [d.id, d.bus, address, d.slot, d.port && 'USB ' + d.port].filter(Boolean).join(' · ');
            add('board-' + d.id, label + lock, info, d.type === 'ich9' ? undefined : () => PVE.qemu.BoardEdit.open(view, d), 'microchip');
            const attach = (bus, id, title) => {
                const allowed = Ext.state.Manager.get('GuiCap').vms['VM.Config.Disk'];
                add('port-' + bus + '-' + id, '↳ ' + title, gettext('Free'),
                    allowed ? () => PVE.qemu.BoardEdit.attach(view, id, bus) : undefined,
                    allowed ? 'plus' : 'microchip');
            };
            if (d.type === 'qemu-xhci') {
                for (const [key] of free.usb.filter(([id]) => id.startsWith(d.id + ':'))) {
                    attach('usbdisk', key, 'USB · ' + gettext('Port') + ' ' + key.split(':')[1]);
                }
            } else if (d.slot && free.nvme.some(([id]) => 'nvme' + id === d.slot)) {
                attach('nvme', d.slot.slice(4), gettext('Onboard NVMe slot') + ' ' + d.slot.slice(4));
            }
            if (['asmedia1062', 'pcie-ahci', 'ich9'].includes(d.type)) {
                for (const p of ports.filter((item) => item.id === d.id).sort((a, b) => a.port - b.port)) {
                    const prefix = '↳ ' + gettext('Port') + ' ' + (p.port + 1) + ' · SATA ' + p.index;
                    if (p.drive && rows[p.drive]) {
                        view.originalBoardRows[p.drive] = { ...rows[p.drive] };
                        rows[p.drive].order = ++order;
                        rows[p.drive].header = prefix + ' · ' + p.drive;
                        rows[p.drive].cdheader = prefix + ' · ' + gettext('CD/DVD Drive');
                    } else {
                        add('port-' + p.index, prefix, gettext('Free'),
                            () => PVE.qemu.BoardEdit.attach(view, p.index), 'plus');
                    }
                }
            }
        }
    },
});
