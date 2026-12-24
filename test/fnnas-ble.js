// Run with node test/fnnas-ble.js.
const assert = require('node:assert/strict');
let ble;
global.gettext = (label) => label;
global.Ext = { define: (_name, definition) => { ble = definition; } };
require('../www/manager6/qemu/FnnasBle.js');

const adv = (raw) => ({ raw, address: '02:00:00:00:00:01', local: true, type: 0 });
const sr = (raw) => ({ ...adv(raw), type: 4 });
const decode = (...events) => ble.rows(events).at(-1).parsed;

// NAS BLE v0.4 examples A, B, C.
assert.equal(decode(adv('0201060A16FD7010083382120000')).state, 0);
const sample = adv('0201061A16FD701008333801020331AABBCC8A12080021236401224E4153');
const name = sr('06094D794E4153');
const deviceName = sr('10169a078b104d456d696e692d41423830');
const paired = ble.rows([sample, deviceName]);
assert.equal(paired[0].parsed.name, 'MEmini-AB80');
assert.equal(paired[0].name, 'MEmini-AB80');
assert.equal(paired[1].name, undefined);
assert.equal(deviceName.name, undefined);
assert.equal(paired[0].uuid, '0x079A');
assert.equal(paired[1].uuid, '0xFD70');
assert.notEqual(paired[0].parsed, paired[1].parsed);
assert.deepEqual(paired[0].parsed.packets, { SR: deviceName.raw });
assert.deepEqual(paired[1].parsed.packets, { ADV: sample.raw });
assert.equal(paired[1].parsed.name, undefined);
assert.equal(paired[0].parsed.ip, undefined);
assert.ok(!JSON.stringify(paired[0].parsed).includes('ADV'));
assert.ok(!JSON.stringify(paired[1].parsed).includes('SR'));
assert.equal(paired[0].parsed.tree.find((field) => field.label === 'Service UUID').value, '0x079A');
assert.equal(paired[0].parsed.tree.find((field) => field.label === 'Name (0x10)').offsets[0], 'SR6');
assert.equal(decode(deviceName), undefined);
const broken = ble.rows([sample, sr('06169a078b104d')]);
assert.ok(broken[0].parsed.incomplete);
assert.ok(!broken[1].parsed.incomplete);
const { tree, packets, ...summary } = decode(sample, name);
assert.equal(packets.SR, undefined);
assert.equal(ble.rows([sample, name])[0].parsed.name, 'MyNAS');
assert.ok(!tree.some((item) => item.label.includes('Scan response')));
assert.deepEqual(summary, {
    outerVersion: 0, version: 0, state: 2, name: undefined, model: '010203',
    device: 'AABBCC', ip: '192.168.100.1', port: 8080, network: 'NAS',
});
assert.equal(decode(adv('0201061416FD701008333801020331AABBCC841208000100')).ip, null);
assert.equal(decode(sample, { ...name, local: false }).name, undefined);
assert.equal(decode(sample, { ...name, address: 'other' }).name, undefined);
assert.equal(decode(sample, adv('020106'), name).name, undefined);

// Little-endian UUID, six-byte ID, long ipPort and short UTF-8 netName.
const split = adv('121670fd100833610102030405068d120c0085');
const response = sr('0d1670fd013f0102162222e7bd91');
const [reply, request] = ble.rows([{ ...split, seq: 11 }, { ...response, seq: 12 }]);
const joined = request.parsed;
assert.equal(joined.responseSeq, 12);
assert.equal(reply.parsed.broadcastSeq, 11);
assert.equal(joined.continuation, 10);
assert.equal(reply.parsed.ip, undefined);
assert.equal(decode(split, { ...response, local: false }).ip, undefined);
assert.equal(decode(split, { ...response, address: 'other' }).ip, undefined);
assert.equal(decode(split, sample, response).ip, undefined);
assert.equal(joined.device, '010203040506');
assert.equal(joined.ip, '192.168.1.2');
assert.equal(joined.port, 5666);
assert.equal(joined.network, '网');
assert.equal(joined.state, 3);
const address = joined.tree.find((item) => item.label.startsWith('NAS data')).children
    .find((item) => item.label.startsWith('Network address'));
assert.deepEqual(address.children[0].offsets, ['ADV18', 'SR4']);
assert.deepEqual(address.children.find((item) => item.label === 'Port').offsets, ['SR8', 'SR9']);
assert.equal(decode(split).incomplete, true);
assert.equal(decode(split, sr('041670fd01')).incomplete, true);

const business = (hex) => ble.parse({
    ...ble.fields(Buffer.from([8 + hex.length / 2, 22, 112, 253, 16, 8, 51,
        128 + hex.length / 2, 18, ...Buffer.from(hex, 'hex')]).toString('hex')),
});
assert.equal(business('070183024e4153').network, 'NAS');
assert.equal(business('040081fe000100').ip, null);
assert.equal(business('04000100830241').incomplete, true);
assert.equal(business('04000100830241').state, 1);
assert.equal(business('040080').incomplete, true);
assert.equal(business('04008002').incomplete, undefined);
assert.deepEqual(business('04008002').tree.at(-1).children.at(-1).children.at(-1).offsets,
    ['ADV11', 'ADV12']);
assert.equal(business('04008001').incomplete, true);
assert.equal(business('040012e7bd').incomplete, true);
assert.equal(business('2000').state, undefined);
assert.equal(decode(adv('0f16fd701008338212000083104e4153'), name).name, 'NAS');
assert.ok(decode(adv('ff16fd70100833')).incomplete);
assert.ok(JSON.stringify(business('040081feff')).includes('Unknown TLV'));
// Six-byte device ID followed by a compressed IP and a big-endian port.
const live = adv('0201061b1670fd1008333820d04c6101020304050688120400413f09711623');
const packet = decode(live, deviceName);
assert.equal(packet.device, '010203040506');
assert.equal(packet.state, 1);
assert.equal(packet.ip, '192.168.9.113');
assert.equal(packet.port, 5667);
assert.equal(packet.incomplete, undefined);
for (const parsed of [packet, paired[0].parsed, joined, reply.parsed]) {
    const [source, raw] = Object.entries(parsed.packets)[0];
    const leaves = (nodes) => nodes.flatMap((node) => node.children ? leaves(node.children) : node.offsets);
    const covered = new Set(leaves(parsed.tree));
    for (let index = 0; index < raw.length / 2; index++) {
        assert.ok(covered.has(source + index), source + index);
    }
    for (const node of parsed.tree.filter((item) => item.children)) {
        assert.deepEqual(new Set(node.offsets), new Set(leaves(node.children)));
    }
}
assert.deepEqual(address.offsets, ['ADV18', 'SR4', 'SR5', 'SR6', 'SR7', 'SR8', 'SR9']);
const duplicate = decode(adv('0e1670fd1008338212040082120c00'));
assert.equal(duplicate.incomplete, true);
assert.equal(duplicate.state, 1);
assert.equal(ble.rows([{ ...sample, uuid: 123 }, name])[1].uuid, 123);
assert.equal(ble.rows([sample, name])[0].uuid, undefined);
assert.equal(ble.rows([sample, deviceName, sr('020106')])[0].parsed, undefined);
assert.equal(ble.rows([sample, sr('04169a078b')])[0].parsed, undefined);
assert.equal(ble.rows([sample, sr('0316fd70')])[0].uuid, '0xFD70');
assert.equal(ble.rows([sample, sr('0316fd70')])[0].name, undefined);
assert.equal(ble.rows([adv('0f16fd701008338212000083104e4153')])[0].name, 'NAS');
for (const raw of ['', 'ff', 'xx', '020106', '0616fd70100834']) {
    assert.equal(decode(adv(raw)), undefined);
}
