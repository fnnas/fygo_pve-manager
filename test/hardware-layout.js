// Run on an isolated, rendered PVE.qemu.HardwareView with polling stopped.
// Supply the node's x86 machines API response. Only synthetic pending rows are loaded.
function testHardwareLayout(grid, entries) {
    const node = grid.pveSelNode.data.node;
    const board = PVE.qemu.Board;
    const column = grid.getColumns()[0];
    const originalWidth = column.getWidth();
    board.remember(entries, node);
    const boards = entries.filter((e) => e.type === 'custom');
    const check = (ok, message) => {
        if (!ok) {
            throw new Error(message);
        }
    };
    const load = (config) => {
        const store = grid.rstore;
        store.loadData(
            Object.entries(config).map(([key, value]) =>
                typeof value === 'object' ? { key, ...value } : { key, value },
            ),
        );
        store.fireEvent('load', store, store.getRange(), true);
        const keys = grid
            .getStore()
            .getRange()
            .map((rec) => rec.data.key);
        check(keys.length === new Set(keys).size, 'duplicate hardware row');
        return keys;
    };
    check(boards.length > 0, 'empty machine catalog');
    const consecutive = (keys, ...expected) => {
        const start = keys.indexOf(expected[0]);
        check(
            start >= 0 && expected.every((key, i) => keys[start + i] === key),
            expected.join(' -> ') + ' in ' + keys.join(','),
        );
    };
    for (const { id, profile } of boards) {
        const config = { machine: id };
        for (const d of profile.devices) {
            if (/^net\d+$/.test(d.slot)) {
                config[d.slot] = 'virtio=00:11:22:33:44:55';
            } else if (/^nvme\d+$/.test(d.slot)) {
                config[d.slot] = 'local:1';
            }
        }
        const keys = load(config);
        for (const d of profile.devices) {
            const key = 'board-' + d.id;
            check(keys.includes(key), id + ' ' + key);
            if (d.bus && d.type !== 'xio3130-downstream' && d.type !== 'fnoscheck') {
                consecutive(keys, 'board-' + d.bus, key);
            }
            if (config[d.slot]) {
                consecutive(keys, key, d.slot);
            }
            if (d.ports && Array.isArray(d.ports)) {
                consecutive(keys, key, ...d.ports.map((i) => 'port-' + i));
            }
        }
    }

    const mixed = {
        machine: 'orico-cf56-pro',
        sata3: 'local:1',
        sata4: 'none,media=cdrom',
        nvme12: 'local:1,nvme-slot=0',
        nvme13: 'local:1,nvme-controller=12',
        usbdisk0: 'local:1,usb-port=xhci:4',
    };
    let keys = load(mixed);
    consecutive(
        keys,
        'board-pcie.00.1b.0',
        'board-fygo-switch',
        'board-switch-nvme0',
        'nvme12',
        'nvme13',
        'board-switch-nvme1',
        'port-nvme-1',
    );
    consecutive(keys, 'board-asm0', 'port-0', 'port-1', 'port-2', 'sata4', 'sata3');
    consecutive(keys, 'board-xhci', 'board-fnoscheck', 'port-usbdisk-xhci:3', 'usbdisk0');
    check(grid.hardwareLayout.get('nvme13').depth === 4, 'namespace depth');
    check(load(mixed).join() === keys.join(), 'stable refresh');
    check(column.getWidth() >= originalWidth, 'room for nested rows');
    const disk = 'local:1';
    const cd = 'none,media=cdrom';
    const cloud = 'local:vm-100-cloudinit,media=cdrom';
    for (const value of [undefined, disk, cd, cloud]) {
        for (const pending of [disk, cd, cloud]) {
            load({ ...mixed, sata3: { value, pending } });
            const record = grid.getStore().getById('sata3');
            const cell = grid.getView().getNode(record).querySelector('td');
            check(cell.innerText.includes('SATA 3'), 'preserve port for pending media');
            check(cell.classList.contains('pve-itype-icon-cdrom') === (pending === cd), 'CD icon');
            check(!!cell.querySelector('.fa-cloud') === (pending === cloud), 'CloudInit icon');
        }
    }
    keys = load({ ...mixed, sata3: { value: mixed.sata3, delete: 1 } });
    consecutive(keys, 'board-asm0', 'port-0', 'port-1', 'port-2', 'sata4', 'port-3');
    check(keys.includes('sata3') && !grid.hardwareLayout.has('sata3'), 'pending removal');
    check(
        load(mixed).join() === load({ ...mixed, sata3: 'local:1,disconnected=1' }).join(),
        'disconnect keeps the physical port',
    );
    const tb = {
        machine: 'q35',
        thunderbolt0: 'model=usb4-generic',
        tbpeer0: 'host=thunderbolt0,port=2,bridge=vmbr0',
        tbdock1: 'parent=tbdock0,port=2',
        tbdock0: 'host=thunderbolt0,port=1,disconnected=1',
        hostpci0: '0000:01:00.0,pcie=1,tb-dock=tbdock1,tb-slot=1',
        nvme0: 'local:1,nvme-dock=tbdock1,disconnected=1',
        nvme1: 'local:1,nvme-dock=tbdock0,nvme-dock-port=1',
    };
    keys = load(tb);
    consecutive(
        keys,
        'thunderbolt0',
        'tbdock0',
        'nvme1',
        'tbdock1',
        'nvme0',
        'hostpci0',
        'tbpeer0',
    );
    check(!grid.rows['board-asm0'] && !grid.rows.sata3.header.includes('↳'), 'restore rows');
    keys = load({
        ...tb,
        nvme1: { value: tb.nvme1, pending: 'local:1,nvme-dock=tbdock1,nvme-dock-port=3' },
    });
    consecutive(keys, 'thunderbolt0', 'tbdock0', 'tbdock1', 'nvme0', 'nvme1', 'hostpci0');
    keys = load({ ...tb, tbdock0: 'disconnected=1' });
    consecutive(keys, 'thunderbolt0', 'tbpeer0');
    consecutive(keys, 'tbdock0', 'nvme1', 'tbdock1');
    for (const parent of ['tbdock1', 'tbdock3']) {
        keys = load({ ...tb, tbdock0: 'parent=' + parent + ',port=1' });
        for (const key of Object.keys(tb)) {
            check(keys.includes(key), 'missing row ' + key);
        }
    }
    const mini = { machine: 'azw-me-mini-v1-0', wlan0: 'family=rtw88,chip=8822ce,bridge=vmbr0' };
    keys = load(mini);
    consecutive(keys, 'board-xhci-tb', 'port-usbdisk-xhci-tb:1', 'port-usbdisk-xhci-tb:2',
        'port-usbdisk-xhci-tb:3', 'port-usbdisk-xhci-tb:4');
    consecutive(keys, 'board-xhci', 'board-fnoscheck', 'port-usbdisk-xhci:3', 'port-usbdisk-xhci:4', 'wlan0');
    check(grid.rows.wlan0.renderer(mini.wlan0).includes('00:14.3'), 'integrated Wi-Fi position');
    const usbRadio = mini.wlan0.replace('8822ce', '8822cu');
    load({ ...mini, wlan0: usbRadio });
    check(!grid.rows.wlan0.renderer(usbRadio).includes('00:14.3'), 'USB radio keeps normal location');
    const components = board.encode(
        JSON.stringify([
            { id: 'addon', type: 'pcie-ahci', bus: 'spare', ports: [7, 6] },
            { id: 'spare', type: 'root-port', slot: 'spare', addr: '4.0' },
        ]),
    );
    keys = load({ machine: 'q35', components, sata6: 'local:1' });
    consecutive(keys, 'board-spare', 'board-addon', 'port-7', 'sata6');
    for (const machine of ['q35', 'pc']) {
        keys = load({ machine, sata0: 'local:1', net0: 'virtio', hostpci0: '0000:01:00.0' });
        check(!grid.hardwareLayout.size && !keys.some((k) => k.startsWith('board-')), machine);
        check(column.getWidth() === originalWidth, 'normal grid width');
        consecutive(keys, 'machine', 'sata0', 'net0', 'hostpci0');
    }
    return boards.length;
}
