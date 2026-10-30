Ext.define('PVE.qemu.DiskIdentity', {
    singleton: true,

    // QEMU's default CID prefix, excluding CRC7 and the end bit.
    cardDefaults: {
        emmc: 'aa015851454d55212101deadbeef29',
        sdcard: 'aa585951454d552101deadbeef0062',
    },

    cardCid: function (type, cid, values) {
        const { cardModel, cardRevision, cardSerial } = values;
        if (!cardModel && !cardRevision && !cardSerial) {
            return cid;
        }

        const bytes = Array.from((cid || this.cardDefaults[type]).slice(0, 30).match(/../g), (b) =>
            parseInt(b, 16),
        );
        const nameLength = type === 'emmc' ? 6 : 5;
        if (cardModel) {
            const name = cardModel.padEnd(nameLength, ' ');
            for (let i = 0; i < nameLength; i++) {
                bytes[3 + i] = name.charCodeAt(i);
            }
        }
        const revisionOffset = 3 + nameLength;
        if (cardRevision) {
            bytes[revisionOffset] = parseInt(cardRevision, 16);
        }
        if (cardSerial) {
            for (let i = 0; i < 4; i++) {
                bytes[revisionOffset + 1 + i] = parseInt(cardSerial.slice(2 * i, 2 * i + 2), 16);
            }
        }
        // The seven-bit remainder uses x^7 + x^3 + 1, followed by the end bit.
        let crc = 0;
        for (const byte of bytes) {
            for (let bit = 7; bit >= 0; bit--) {
                const feedback = ((crc >> 6) ^ (byte >> bit)) & 1;
                crc = ((crc << 1) & 0x7f) ^ (feedback ? 0x09 : 0);
            }
        }
        bytes.push((crc << 1) | 1);
        return bytes.map((byte) => byte.toString(16).padStart(2, '0')).join('');
    },

    showCardIdentity: function (view, type, cid) {
        const hex = cid || this.cardDefaults[type];
        const length = type === 'emmc' ? 6 : 5;
        const end = 6 + 2 * length;
        const model = hex
            .slice(6, end)
            .match(/../g)
            .map((b) => String.fromCharCode(parseInt(b, 16)))
            .join('');
        const values = {
            cardModel: /^[\x20-\x7e]+$/.test(model) ? model.trimEnd() : '',
            cardRevision: hex.slice(end, end + 2),
            cardSerial: hex.slice(end + 2, end + 10),
        };
        for (const [name, value] of Object.entries(values)) {
            view.down(`field[name=${name}]`)?.setEmptyText(value || gettext('From CID'));
        }
    },

    cardFields: function (view, cardBinding) {
        return [
            {
                xtype: 'textfield',
                name: 'cardModel',
                fieldLabel: gettext('Model'),
                emptyText: gettext('From CID'),
                maxLength: 6,
                validator: (value) =>
                    (/^[\x20-\x7e]*$/.test(value) &&
                        value.length <= (view.getViewModel().get('isSDCard') ? 5 : 6)) ||
                    gettext('Use up to six printable ASCII characters for eMMC or five for SD.'),
                bind: { disabled: cardBinding, hidden: cardBinding },
            },
            {
                xtype: 'textfield',
                name: 'cardRevision',
                fieldLabel: gettext('Product revision'),
                emptyText: gettext('From CID'),
                maxLength: 2,
                validator: (value) =>
                    !value ||
                    /^[0-9a-f]{2}$/i.test(value) ||
                    gettext('Enter two hexadecimal digits.'),
                bind: { disabled: cardBinding, hidden: cardBinding },
            },
            {
                xtype: 'textfield',
                name: 'cardSerial',
                fieldLabel: gettext('Serial number'),
                emptyText: gettext('From CID'),
                maxLength: 8,
                validator: (value) =>
                    !value ||
                    /^[0-9a-f]{8}$/i.test(value) ||
                    gettext('Enter eight hexadecimal digits.'),
                bind: { disabled: cardBinding, hidden: cardBinding },
            },
        ];
    },
});
