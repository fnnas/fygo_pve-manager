(() => {
    const translations = {
        zh_CN: {
            'Use up to 16 printable ASCII characters.': '最多输入 16 个可打印 ASCII 字符。',
            'Use up to 20 printable ASCII characters.': '最多输入 20 个可打印 ASCII 字符。',
            'A blank serial number uses the disk ID. A disconnected USB disk uses its saved serial number when it reconnects.':
                '留空时使用磁盘 ID 作为序列号。USB 磁盘重新连接时使用已保存的序列号。',
            'Custom information': '自定义信息',
            'From CID': '沿用 CID',
            'Product revision': '产品版本',
            'Use up to six printable ASCII characters for eMMC or five for SD.':
                'eMMC 最多填写 6 个可打印 ASCII 字符，SD 卡最多 5 个。',
            'Enter two hexadecimal digits.': '请输入 2 位十六进制数。',
            'Enter eight hexadecimal digits.': '请输入 8 位十六进制数。',
            'These fields override the corresponding bytes of the raw CID and recalculate its CRC. Blank fields keep the CID values. Shut down and start the VM to reattach the card with the new identity.':
                '这些字段覆盖原始 CID 的相应字节并重新计算 CRC。留空时沿用 CID 原值。完全关机再启动后，重新接入的卡会使用新标识。',
            'NVMe model and firmware overrides require QEMU support. Reconnecting a hotpluggable enclosure uses its saved identity. Direct NVMe and built-in dock controller identity changes require a cold restart.':
                'NVMe 型号和固件版本需要 QEMU 支持。支持热插拔的硬盘盒重新接入时使用已保存的标识。直连 NVMe 和扩展坞内置控制器的标识需要完全关机再启动。',
        },
        zh_TW: {
            'Use up to 16 printable ASCII characters.': '最多輸入 16 個可列印 ASCII 字元。',
            'Use up to 20 printable ASCII characters.': '最多輸入 20 個可列印 ASCII 字元。',
            'A blank serial number uses the disk ID. A disconnected USB disk uses its saved serial number when it reconnects.':
                '留空時使用磁碟 ID 作為序號。USB 磁碟重新連線時使用已儲存的序號。',
            'Custom information': '自訂資訊',
            'From CID': '沿用 CID',
            'Product revision': '產品版本',
            'Use up to six printable ASCII characters for eMMC or five for SD.':
                'eMMC 最多輸入 6 個可列印 ASCII 字元，SD 卡最多 5 個。',
            'Enter two hexadecimal digits.': '請輸入 2 位十六進位數。',
            'Enter eight hexadecimal digits.': '請輸入 8 位十六進位數。',
            'These fields override the corresponding bytes of the raw CID and recalculate its CRC. Blank fields keep the CID values. Shut down and start the VM to reattach the card with the new identity.':
                '這些欄位會覆寫原始 CID 的對應位元組並重新計算 CRC。留空時沿用 CID 原值。完全關機再啟動後，重新接入的卡會使用新識別資訊。',
            'NVMe model and firmware overrides require QEMU support. Reconnecting a hotpluggable enclosure uses its saved identity. Direct NVMe and built-in dock controller identity changes require a cold restart.':
                'NVMe 型號和韌體版本需要 QEMU 支援。支援熱插拔的硬碟盒重新接入時會使用已儲存的識別資訊。直連 NVMe 和擴充基座內建控制器的識別資訊須完全關機再啟動。',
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
