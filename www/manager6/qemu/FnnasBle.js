// fnnas NAS BLE v0.4. Carry byte offsets through ADV/SR reassembly.
Ext.define('PVE.qemu.FnnasBle', {
    singleton: true,

    fields: function (raw, source = 'ADV') {
        const fields = { raw };
        if (!/^(?:[0-9a-f]{2}){1,31}$/i.test(raw)) {
            return fields;
        }
        const bytes = raw.match(/../g).map((pair, offset) => ({
            value: parseInt(pair, 16), index: source + offset,
        }));
        for (let pos = 0; pos < bytes.length;) {
            const length = bytes[pos++].value;
            if (!length || pos >= bytes.length) {
                break;
            }
            const type = bytes[pos].value;
            const value = bytes.slice(pos + 1, pos + length);
            const adHeader = bytes.slice(pos - 1, pos + 1);
            const uuid = value.slice(0, 2).map((b) => b.value).join(',');
            if (type === 0x16 && (uuid === '112,253' || uuid === '253,112')) {
                fields.uuid = value.slice(0, 2);
                fields.service = value.slice(2);
                fields.serviceHeader = adHeader;
            } else if (source === 'SR' && type === 0x16 && uuid === '154,7' &&
                value[2]?.value >= 0x80 && value[3]?.value === 0x10) {
                // The observed 0x079A name is independent of FD70 continuation bytes.
                fields.nameService = value;
                fields.nameServiceHeader = adHeader;
            } else if (type === 9) {
                fields.name = value;
                fields.nameHeader = adHeader;
            } else if (type === 1) {
                fields.flags = adHeader.concat(value);
            }
            if (pos + length > bytes.length) {
                fields.truncated = true;
            }
            pos += length;
        }
        return fields;
    },

    parse: function (adv, response = {}, consumed = 0) {
        const data = adv?.service;
        if (adv && (!data || !(data[0]?.value & 16) || data[1]?.value !== 8 || data[2]?.value !== 51)) {
            return undefined;
        }
        const result = { packets: adv ? { ADV: adv.raw } : { SR: response.raw }, tree: [] };
        const values = (bytes) => bytes.map((b) => b.value);
        const hex = (v) => v.toString(16).padStart(2, '0').toUpperCase();
        const raw = (bytes) => values(bytes).map(hex).join('');
        const add = (parent, label, value, bytes, color) => {
            parent.push({ label, value, offsets: bytes.map((b) => b.index), color });
        };
        const group = (parent, label) => {
            const children = [];
            parent.push({ label, children });
            return children;
        };
        const addHeader = (parent, bytes) => {
            add(parent, gettext('Advertising data') + ' (Len / Type)', raw(bytes), bytes);
        };
        const error = (parent, reason, bytes) => {
            result.incomplete = true;
            add(parent, reason, raw(bytes), bytes, '#de4848');
        };
        const decode = (parent, label, bytes) => {
            try {
                const value = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(values(bytes)));
                add(parent, label, value, bytes);
                return value;
            } catch {
                error(parent, gettext('Invalid UTF-8'), bytes);
                return undefined;
            }
        };
        if (adv) {
            const header = group(result.tree, gettext('Advertising header') + ' (ADV)');
            if (adv.flags) {
                add(header, 'Flags (0x01)', raw(adv.flags.slice(2)), adv.flags);
            }
            addHeader(header, adv.serviceHeader);
            add(header, gettext('Service UUID'), '0xFD70', adv.uuid);
            result.outerVersion = data[0].value >> 5;
            add(header, gettext('Version'), result.outerVersion, [data[0]]);
            add(header, gettext('Service type'), '0x08 · ' + gettext('Peripheral popup'), [data[1]]);
            add(header, gettext('Device type'), '0x33 · NAS', [data[2]]);
            add(header, gettext('Reserved bits'), '0x' + hex(data[0].value & 15), [data[0]]);
            if (adv.truncated) {
                error(header, gettext('Truncated data'), data);
            }
        }
        const device = adv ? group(result.tree, gettext('Device information')) : result.tree;
        const endpoint = (parent, bytes) => {
            const format = bytes[0]?.value;
            const type = format >> 5;
            const selector = format & 31;
            const prefixes = [[], [192, 168], [10], [169, 254], [172, 16], []];
            const types = ['NONE', 'SUFFIX_192', 'SUFFIX_10', 'LINKLOCAL', 'SUFFIX_172', 'FULL_IPV4'];
            const size = [0, 2, 3, 2, 2, 4][type];
            if (!bytes.length || size === undefined || bytes.length !== 1 + size + (selector === 31 ? 2 : 0)) {
                error(parent, gettext('Invalid IP format or length'), bytes);
                return;
            }
            add(parent, gettext('IP encoding'), type + ' · ' + types[type], [bytes[0]]);
            const ports = [0, 80, 443, 8080, 5000, 1883];
            const names = [gettext('Not specified'), 'HTTP', 'HTTPS', 'HTTP-alt', 'TCP 5000', 'MQTT'];
            const name = selector === 31 ? gettext('Custom') : names[selector] || gettext('Reserved');
            add(parent, gettext('Port selector'), selector + ' · ' + name, [bytes[0]]);
            const ip = bytes.slice(1, 1 + size);
            result.ip = type ? prefixes[type].concat(values(ip)).join('.') : null;
            add(parent, 'IPv4', result.ip ?? gettext('Not specified'), type ? ip : [bytes[0]]);
            result.port = selector === 31
                ? bytes[size + 1].value * 256 + bytes[size + 2].value : ports[selector];
            add(parent, gettext('Port'), result.port || name, selector === 31 ? bytes.slice(-2) : [bytes[0]]);
        };
        let tail = adv ? response.service || [] : [];
        let seenBusiness = false;
        const readList = (bytes, parent, inner) => {
            for (let pos = 0; pos < bytes.length;) {
                const start = pos;
                const code = bytes[pos++].value;
                const long = code >= 128;
                const tag = long ? bytes[pos++]?.value : code & 15;
                // Only inner short lengths encode size minus one.
                const size = long ? code & 127 : (code >> 4) + Number(inner);
                const value = bytes.slice(pos, pos + size);
                // Only one ADV 0x12 may own the scan response continuation.
                if (!inner && tag === 18) {
                    if (!adv || seenBusiness) {
                        error(parent, gettext('Unexpected NAS data (0x12)'), bytes.slice(start, pos + size));
                        pos += size;
                        continue;
                    }
                    seenBusiness = true;
                }
                if (!inner && tag === 18 && value.length < size) {
                    const missing = size - value.length;
                    const extra = tail.slice(0, missing);
                    if (extra.length) {
                        result.continuation = extra.length;
                        add(parent, gettext('Continuation') + ' (SR)', extra.length + ' B', extra);
                        value.push(...extra);
                    }
                    tail = [];
                }
                if (tag === undefined || value.length !== size || (!inner && !size)) {
                    error(parent, gettext('Truncated data'), bytes.slice(start, pos).concat(value));
                    break;
                }
                const label = '0x' + hex(tag);
                if (!inner && [0x38, 0x31, 0x61].includes(code)) {
                    const model = code === 0x38;
                    result[model ? 'model' : 'device'] = raw(value);
                    add(device, (model ? gettext('Model ID') : gettext('Device ID')) + ' TL',
                        '0x' + hex(code), [bytes[start]]);
                    add(device, model ? gettext('Model ID') : gettext('Device ID'), raw(value), value);
                } else if (!inner && tag === 16) {
                    add(device, gettext('Name') + ' TL', raw(bytes.slice(start, pos)), bytes.slice(start, pos));
                    result.name = decode(device, gettext('Name'), value);
                } else {
                    const title = inner ? [null, gettext('Network address'), gettext('Network prefix')][tag]
                        : tag === 18 ? gettext('NAS data') : null;
                    const node = group(parent, (title || gettext('Unknown TLV')) + ' (' + label + ')');
                    add(node, gettext('Encoding'), long ? gettext('Long form') : gettext('Short form'),
                        bytes.slice(start, pos));
                    add(node, gettext('Length'), size + ' B', [bytes[start]]);
                    if (!inner && tag === 18) {
                        business(node, value);
                    } else if (inner && tag === 1) {
                        endpoint(node, value);
                    } else if (inner && tag === 2 && !size) {
                        result.network = '';
                        add(node, gettext('Network prefix'), gettext('Not specified'), bytes.slice(start, pos));
                    } else if (inner && tag === 2 && size <= 6) {
                        result.network = decode(node, gettext('Network prefix'), value);
                    } else if (inner && tag === 2) {
                        error(node, gettext('Invalid length'), value);
                    } else {
                        add(node, gettext('Raw data'), raw(value), value);
                    }
                }
                pos += size;
            }
        };
        const business = (node, bytes) => {
            if (bytes.length < 2) {
                error(node, gettext('Invalid length'), bytes);
                return;
            }
            const first = bytes[0].value;
            result.version = first >> 5;
            add(node, gettext('Version'), result.version, [bytes[0]]);
            if (result.version !== 0) {
                error(node, gettext('Unsupported version'), bytes);
                return;
            }
            result.state = (first >> 2) & 7;
            const states = [gettext('Not configured'), gettext('Network configured'),
                gettext('Initialized'), gettext('Bound to another user')];
            const colors = ['#808080', '#ad7900', '#219653', '#3484d2'];
            add(node, gettext('Status'), result.state + ' · ' + (states[result.state] || gettext('Reserved')),
                [bytes[0]], colors[result.state] || '#dd7700');
            add(node, gettext('Reserved bits'), first & 3, [bytes[0]]);
            add(node, gettext('Reserved byte'), '0x' + hex(bytes[1].value), [bytes[1]]);
            readList(bytes.slice(2), node, true);
        };
        if (adv) {
            readList(data.slice(3), result.tree, false);
            if (adv.name && !result.name) {
                addHeader(device, adv.nameHeader);
            }
            result.name ??= adv.name && decode(device, gettext('Complete local name'), adv.name);
        } else {
            const scan = result.tree;
            if (response.uuid) {
                addHeader(scan, response.serviceHeader);
                add(scan, gettext('Service UUID'), '0xFD70', response.uuid);
                if (consumed) {
                    add(scan, gettext('Continuation') + ' (ADV 0x12)', consumed + ' B',
                        response.service.slice(0, consumed));
                }
                const rest = response.service.slice(consumed);
                if (rest.length && rest[1]?.value === 0x10 && rest[0].value >= 128) {
                    readList(rest, scan, false);
                } else if (rest.length) {
                    add(scan, gettext('Raw data'), raw(rest), rest);
                }
            }
            if (response.nameService) {
                const bytes = response.nameService;
                addHeader(scan, response.nameServiceHeader);
                add(scan, gettext('Service UUID'), '0x079A', bytes.slice(0, 2));
                add(scan, gettext('Name') + ' TL', raw(bytes.slice(2, 4)), bytes.slice(2, 4));
                const size = bytes[2].value & 127;
                if (size && size === bytes.length - 4) {
                    const name = decode(scan, gettext('Name') + ' (0x10)', bytes.slice(4));
                    result.name ??= name;
                } else {
                    error(scan, gettext('Invalid length'), bytes.slice(2));
                }
            }
            if (response.name) {
                addHeader(scan, response.nameHeader);
                const name = decode(scan, gettext('Complete local name'), response.name);
                result.name ??= name;
            }
            if (response.truncated) {
                error(scan, gettext('Truncated data'), response.service || response.name || []);
            }
        }
        if (adv && !device.length) {
            result.tree.splice(1, 1);
        }
        const collect = (nodes) => [...new Set(nodes.flatMap((node) => {
            if (node.children) {
                node.offsets = collect(node.children);
            }
            return node.offsets;
        }))];
        collect(result.tree);
        return result;
    },

    rows: function (events) {
        const pending = new Map();
        const rows = events.map((event) => ({ ...event }));
        for (const row of rows) {
            const key = [row.address, row.local].join('/');
            const fields = this.fields(row.raw, row.type === 4 ? 'SR' : 'ADV');
            if (row.type === 4) {
                const previous = pending.get(key);
                if (previous && (fields.name || fields.service || fields.nameService)) {
                    const broadcast = previous.row;
                    if (fields.service && broadcast.parsed.incomplete) {
                        broadcast.parsed = this.parse(previous.fields, fields);
                    }
                    const used = broadcast.parsed.continuation || 0;
                    row.parsed = this.parse(null, fields, used);
                    if (used) {
                        broadcast.parsed.responseSeq = row.seq;
                        row.parsed.broadcastSeq = broadcast.seq;
                    }
                }
                pending.delete(key);
            } else {
                pending.delete(key);
                row.parsed = this.parse(fields);
                if (row.parsed) {
                    pending.set(key, { row, fields });
                }
            }
            // Fill missing columns from this packet only, never from its peer.
            if (row.parsed) {
                row.name ??= row.parsed.name;
                if (fields.uuid || fields.nameService) {
                    row.uuid ??= fields.uuid ? '0xFD70' : '0x079A';
                }
            }
        }
        return rows.reverse();
    },

    raw: function (raw, meta, record) {
        if (!raw) {
            return '';
        }
        const source = record.get('type') === 4 ? 'SR' : 'ADV';
        meta.tdCls = 'pve-ble-raw';
        const bytes = raw.match(/../g).map((byte, i) =>
            '<span style="display:inline-block" data-byte="' + source + i + '">' + Ext.String.htmlEncode(byte) + '</span>');
        return '<div style="font-family:monospace;white-space:normal;word-break:break-all;line-height:1.5">' +
            bytes.join('') + '</div>';
    },

    render: function (data) {
        if (!data) {
            return '—';
        }
        const encode = Ext.String.htmlEncode;
        const branch = (label, children, offsets, open = true) =>
            '<details' + (open ? ' open' : '') + ' style="padding-left:10px"><summary data-offsets="' +
            offsets.join(' ') + '" style="cursor:pointer;font-weight:bold">' +
            encode(label) + '</summary>' + children.map(renderNode).join('') + '</details>';
        const renderNode = (node) => {
            if (node.children) {
                return branch(node.label, node.children, node.offsets);
            }
            return '<div data-offsets="' + node.offsets.join(' ') + '" style="display:grid;' +
                'grid-template-columns:42% 58%;padding-left:8px;overflow-wrap:anywhere">' +
                '<span>' + encode(node.label) + '</span><span style="font-family:monospace;color:' +
                (node.color || 'inherit') + '">' + encode(String(node.value)) + '</span></div>';
        };
        const source = data.packets.SR ? 'SR' : 'ADV';
        const offsets = Array.from({ length: data.packets[source].length / 2 }, (_, i) => source + i);
        return '<div style="white-space:normal;line-height:1.55">' +
            '<button type="button" data-copy-ble style="float:right">' + gettext('Copy JSON') + '</button>' +
            branch(data.packets.SR ? gettext('Scan response') + ' (SR)' : 'fnnas NAS · FD70',
                data.tree, offsets, false) + '</div>';
    },

    bind: function (grid) {
        const view = grid.getView();
        const preview = document.createElement('span');
        preview.className = 'pve-ble-preview';
        const highlight = (field, active) => {
            preview.remove();
            const offsets = field.dataset.offsets.split(' ');
            // Only bytes used for a continuation may point into another row.
            const parsed = view.getRecord(view.findItemByChild(field)).get('parsed');
            const bounds = view.el.dom.getBoundingClientRect();
            const hidden = [];
            for (const row of view.getNodes()) {
                const record = view.getRecord(row);
                if (record.get('parsed') !== parsed &&
                    (parsed.responseSeq === undefined || record.get('seq') !== parsed.responseSeq)) {
                    continue;
                }
                const matches = [];
                for (const byte of row.querySelectorAll('[data-byte]')) {
                    if (offsets.includes(byte.dataset.byte)) {
                        byte.style.backgroundColor = active ? '#ffd65c' : '';
                        byte.style.color = active ? '#111' : '';
                        if (active) {
                            matches.push(byte);
                        }
                    }
                }
                if (matches.length) {
                    const first = matches[0].getBoundingClientRect();
                    const last = matches.at(-1).getBoundingClientRect();
                    if (first.top < bounds.top || last.bottom > bounds.bottom ||
                        matches.some((byte) => {
                            const rect = byte.getBoundingClientRect();
                            return rect.left < bounds.left || rect.right > bounds.right;
                        })) {
                        hidden.push('#' + record.get('seq') + ' ' + matches.map((byte) => byte.textContent).join(''));
                    }
                }
            }
            if (hidden.length) {
                preview.textContent = hidden.join(' · ');
                const rect = field.getBoundingClientRect();
                preview.style.left = Math.max(bounds.left, rect.left) + 'px';
                preview.style.top = rect.bottom + 'px';
                field.appendChild(preview);
                if (preview.getBoundingClientRect().bottom > bounds.bottom) {
                    preview.style.top = rect.top - preview.offsetHeight + 'px';
                }
            }
        };
        view.el.dom.addEventListener('scroll', () => {
            const field = view.el.dom.querySelector('[data-offsets]:hover');
            if (field) {
                highlight(field, true);
            } else {
                preview.remove();
            }
        }, true);
        const delegate = (event, selector, callback) => {
            view.el.dom.addEventListener(event, (ev) => {
                const target = ev.target.closest(selector);
                if (target) {
                    callback(target);
                }
            });
        };
        delegate('mouseover', '[data-offsets]', (field) => highlight(field, true));
        delegate('mouseout', '[data-offsets]', (field) => highlight(field, false));
        // Keep clicks on their original controls if Ext scrolls a tall row on focus.
        view.el.dom.addEventListener('pointerdown', (event) => {
            const control = event.target.closest('[data-copy-ble], summary');
            if (control && event.button === 0) {
                control.setPointerCapture(event.pointerId);
            }
        });
        delegate('click', '[data-copy-ble]', async (button) => {
            const data = view.getRecord(view.findItemByChild(button)).get('parsed');
            try {
                await navigator.clipboard.writeText(JSON.stringify(data, null, 2));
                button.textContent = gettext('Copied');
                Ext.defer(() => { button.textContent = gettext('Copy JSON'); }, 1500);
            } catch {
                Ext.Msg.alert(gettext('Error'), gettext('Copy failed'));
            }
        });
    },
});
