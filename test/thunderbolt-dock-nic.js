// Run in a PVE browser session. This checks the dock wiring without saving any VM.
function testThunderboltDockNIC() {
    const nic = PVE.qemu.ThunderboltDockNIC;
    const check = (ok, reason) => {
        if (!ok) {
            throw new Error(reason);
        }
    };
    const settings = {
        'nic-bridge': 'vmbr1',
        'nic-tag': '4094',
        'nic-rate': '2.5',
        'nic-link-down': '1',
        'nic-mac': '02:00:00:00:00:07',
    };
    const saved = nic.values(settings);
    check(saved['nic-bridge'] === 'vmbr1' && saved['nic-link-down'] === 1, 'retain bridge while unplugged');
    check(saved['nic-tag'] === '4094' && saved['nic-rate'] === '2.5', 'VLAN and rate');
    const unplugged = nic.values({ ...settings, 'nic-bridge': '' });
    check(Object.keys(unplugged).length === 1 && unplugged['nic-mac'] === settings['nic-mac'], 'MAC without bridge');
    const auto = nic.values({ 'nic-bridge': 'vmbr1', 'nic-link-down': '0', 'nic-rate': '0' });
    check(Object.keys(auto).length === 1, 'omit defaults');
    const config = {
        thunderbolt0: 'usb4-generic',
        tbdock0: 'host=thunderbolt0,port=1',
        tbdock1: 'parent=tbdock0,port=2,nic-bridge=vmbr1,nic-link-down=1',
    };
    check(nic.attached(config, 'tbdock1'), 'cable does not detach dock');
    check(!nic.attached({ ...config, thunderbolt0: 'tb3-titan-ridge' }, 'tbdock1'), 'no TB3 cascade');
    config.tbdock0 += ',disconnected=1';
    check(!nic.attached(config, 'tbdock1'), 'ancestor disconnect');
    config.tbdock0 = 'disconnected=1';
    check(!nic.attached(config, 'tbdock1'), 'unbound parent');
    const links = new Map();
    nic.hardware({}, config, links, () => {});
    const layout = PVE.qemu.Board.hardwareLayout(config, [], links);
    check(layout.get('tbdock1-nic').depth === layout.get('tbdock1').depth + 1, 'child indentation');
    check(layout.get('tbdock0-nic').order === layout.get('tbdock0').order + 1, 'parent row adjacency');
}
