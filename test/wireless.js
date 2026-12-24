// Run with node test/wireless.js.
const assert = require('node:assert/strict');
let api;
global.gettext = (label) => label;
global.Ext = { define: (_name, definition) => { api = definition.statics; } };
require('../www/manager6/qemu/WirelessEdit.js');

const existing = [];
for (let i = 1; i <= 32; i++) {
    const ap = api.nextHotspot(existing);
    assert.equal(ap.ssid, 'WiFi-' + i);
    assert.equal(ap.bssid, '02:88:00:00:01:' + i.toString(16).padStart(2, '0'));
    assert.equal(api.validBssid(ap.bssid, existing), true);
    existing.push(ap.bssid.toUpperCase());
    assert.notEqual(api.validBssid(ap.bssid, existing), true);
}

existing.splice(10, 1);
assert.equal(api.nextHotspot(existing.reverse()).bssid, '02:88:00:00:01:0b');
assert.equal(api.nextHotspot(api.presets('8723ds').map((ap) => ap.bssid)).ssid, 'WiFi-1');
