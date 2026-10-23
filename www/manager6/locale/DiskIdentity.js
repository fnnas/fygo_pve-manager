(() => {
    const translations = {
        zh_CN: {
            'Custom information': '自定义信息',
            'From CID': '沿用 CID',
            'Product revision': '产品版本',
            'Use up to six printable ASCII characters for eMMC or five for SD.':
                'eMMC 最多填写 6 个可打印 ASCII 字符，SD 卡最多 5 个。',
            'Enter two hexadecimal digits.': '请输入 2 位十六进制数。',
            'Enter eight hexadecimal digits.': '请输入 8 位十六进制数。',
            'These fields override the corresponding bytes of the raw CID and recalculate its CRC. Blank fields keep the CID values. Shut down and start the VM to reattach the card with the new identity.':
                '这些字段覆盖原始 CID 的相应字节并重新计算 CRC。留空时沿用 CID 原值。完全关机再启动后，重新接入的卡会使用新标识。',
        },
        zh_TW: {
            'Custom information': '自訂資訊',
            'From CID': '沿用 CID',
            'Product revision': '產品版本',
            'Use up to six printable ASCII characters for eMMC or five for SD.':
                'eMMC 最多輸入 6 個可列印 ASCII 字元，SD 卡最多 5 個。',
            'Enter two hexadecimal digits.': '請輸入 2 位十六進位數。',
            'Enter eight hexadecimal digits.': '請輸入 8 位十六進位數。',
            'These fields override the corresponding bytes of the raw CID and recalculate its CRC. Blank fields keep the CID values. Shut down and start the VM to reattach the card with the new identity.':
                '這些欄位會覆寫原始 CID 的對應位元組並重新計算 CRC。留空時沿用 CID 原值。完全關機再啟動後，重新接入的卡會使用新識別資訊。',
        },
    }[Proxmox.defaultLang];
    const catalog = globalThis.__proxmox_i18n_msgcat__;
    const digest = globalThis.fnv31a;
    if (!translations || !catalog || typeof digest !== 'function') {
        return;
    }
    for (const [message, translation] of Object.entries(translations)) {
        const key = digest(message);
        if (!catalog[key]?.[0]) {
            catalog[key] = [translation];
        }
    }
})();
