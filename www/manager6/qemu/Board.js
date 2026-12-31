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

    // Keep each subtree at its root's normal position in the hardware grid.
    // A missing parent or a cycle leaves the affected rows in their original groups.
    hardwareLayout(config, devices, links) {
        const slots = new Map();
        for (const d of devices) {
            const key = 'board-' + d.id;
            if (d.bus) {
                links.set(key, { parent: 'board-' + d.bus, port: d.port });
            }
            if (d.slot && ['root-port', 'xio3130-downstream'].includes(d.type)) {
                slots.set(d.slot, key);
            }
        }
        for (const [key, value] of Object.entries(config)) {
            if (!value) {
                continue;
            }
            if (/^net\d+$/.test(key) && slots.has(key)) {
                links.set(key, { parent: slots.get(key) });
            } else if (/^nvme\d+$/.test(key)) {
                const drive = PVE.Parser.parseQemuDrive(key, value);
                if (!drive) {
                    continue;
                }
                const owner = 'nvme' + (drive['nvme-controller'] ?? drive.index);
                if (drive['nvme-dock']) {
                    links.set(key, {
                        parent: drive['nvme-dock'],
                        port: drive['nvme-dock-port'] ?? 0,
                    });
                } else if (owner !== key) {
                    links.set(key, { parent: owner, port: drive.nsid ?? Number(drive.index) + 1 });
                } else {
                    const slot = 'nvme' + (drive['nvme-slot'] ?? drive.index);
                    if (slots.has(slot)) {
                        links.set(key, { parent: slots.get(slot) });
                    }
                }
            } else if (/^usbdisk\d+$/.test(key)) {
                const location = PVE.Parser.parseQemuDrive(key, value)?.['usb-port'];
                if (location) {
                    const [bus, port] = location.split(':');
                    links.set(key, { parent: 'board-' + bus, port });
                }
            } else if (/^(tbdock|tbpeer)\d+$/.test(key)) {
                const connection = PVE.Parser.parsePropertyString(value);
                const parent = connection?.parent || connection?.host;
                if (parent) {
                    links.set(key, { parent, port: connection.port });
                }
            } else if (/^hostpci\d+$/.test(key)) {
                const pci = PVE.Parser.parsePropertyString(value, 'host');
                if (pci?.['tb-dock']) {
                    links.set(key, { parent: pci['tb-dock'], port: pci['tb-slot'], internal: true });
                }
            }
        }

        const children = new Map();
        const present = new Set(devices.map((d) => 'board-' + d.id));
        for (const [key, { parent, port, internal }] of links) {
            if (!present.has(parent) && !config[parent]) {
                continue;
            }
            if (!children.has(parent)) {
                children.set(parent, []);
            }
            children.get(parent).push({ key, port: Number(port ?? 0), internal });
        }
        const layout = new Map();
        const visit = (key, root, depth) => {
            layout.set(key, { root, depth, order: layout.size });
            const items = children.get(key) ?? [];
            items.sort((a, b) => Number(!!a.internal) - Number(!!b.internal) || a.port - b.port);
            for (const child of items) {
                visit(child.key, root, depth + 1);
            }
        };
        for (const parent of children.keys()) {
            if (!children.has(links.get(parent)?.parent)) {
                visit(parent, parent, 0);
            }
        }
        return layout;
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
        for (const key of view.boardRowKeys ?? []) {
            delete rows[key];
        }
        view.boardRowKeys = [];
        const links = new Map();
        const ports = this.sata(config);
        let order = 0;
        const add = (key, header, value, fn, icon) => {
            view.boardRowKeys.push(key);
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
            const attach = (bus, id, title, port) => {
                const allowed = Ext.state.Manager.get('GuiCap').vms['VM.Config.Disk'];
                const key = 'port-' + bus + '-' + id;
                links.set(key, { parent: 'board-' + d.id, port });
                add(key, '↳ ' + title, gettext('Free'),
                    allowed ? () => PVE.qemu.BoardEdit.attach(view, id, bus) : undefined,
                    allowed ? 'plus' : 'microchip');
            };
            if (d.type === 'qemu-xhci') {
                // Wi-Fi shares the PCI slot, not the USB bus. Keep it at the same depth as xHCI.
                const slot = d.fixed && d.wirelessSlot;
                if (slot && rows[slot.id] && config[slot.id]) {
                    const radio = PVE.Parser.parsePropertyString(config[slot.id]);
                    if (radio?.chip?.endsWith('e')) {
                        const addr = d.addr.split('.')[0] + '.' + slot.function;
                        const original = rows[slot.id];
                        view.originalBoardRows[slot.id] = original;
                        rows[slot.id] = {
                            ...original, group: 10, order: ++order,
                            renderer: (value) => original.renderer(value) + ' · PCI 00:' + Ext.htmlEncode(addr),
                        };
                    }
                }
                for (const [key] of free.usb.filter(([id]) => id.startsWith(d.id + ':'))) {
                    const port = key.split(':')[1];
                    attach('usbdisk', key, 'USB · ' + gettext('Port') + ' ' + port, port);
                }
            } else if (d.slot && free.nvme.some(([id]) => 'nvme' + id === d.slot)) {
                attach('nvme', d.slot.slice(4), gettext('Onboard NVMe slot') + ' ' + d.slot.slice(4));
            }
            if (['asmedia1062', 'pcie-ahci', 'ich9'].includes(d.type)) {
                for (const p of ports.filter((item) => item.id === d.id).sort((a, b) => a.port - b.port)) {
                    const prefix = '↳ ' + gettext('Port') + ' ' + (p.port + 1) + ' · SATA ' + p.index;
                    links.set(p.drive ?? 'port-' + p.index, { parent: 'board-' + d.id, port: p.port });
                    if (p.drive && rows[p.drive]) {
                        view.originalBoardRows[p.drive] = { ...rows[p.drive] };
                        rows[p.drive].header = prefix + ' · ' + p.drive;
                        rows[p.drive].cdheader = prefix + ' · ' + gettext('CD/DVD Drive');
                        rows[p.drive].cloudheader = prefix + ' · ' + gettext('CloudInit Drive');
                    } else {
                        add('port-' + p.index, prefix, gettext('Free'),
                            () => PVE.qemu.BoardEdit.attach(view, p.index), 'plus');
                    }
                }
            }
        }
        PVE.qemu.ThunderboltDockNIC.hardware(view, config, links, add);
        view.hardwareLayout = this.hardwareLayout(config, devices, links);
    },
});
