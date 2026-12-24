(() => {
    const messages = {
        'Wireless Adapter': ['无线网卡', '無線網路卡'],
        'Simulated hotspots': ['模拟热点', '模擬熱點'],
        'Restore defaults': ['恢复默认值', '還原預設值'],
        'Maximum 32 bytes': ['最多 32 字节', '最多 32 位元組'],
        'Enter a unique, nonzero unicast BSSID.': ['请输入不重复的非零单播 BSSID。', '請輸入不重複的非零單播 BSSID。'],
        'WEP requires 5 or 13 bytes, WPA requires 8 to 63 bytes.': [
            'WEP 需要 5 或 13 字节，WPA 系列需要 8 至 63 字节。',
            'WEP 需要 5 或 13 位元組，WPA 系列需要 8 至 63 位元組。',
        ],
        'Invalid channel': ['信道不可用', '頻道不可用'],
        'Default password for encrypted hotspots is password12345. WEP accepts 5 or 13 bytes and WPA accepts 8 to 63 bytes. Use test credentials only.': [
            '加密热点默认密码为 password12345。WEP 支持 5 或 13 字节，WPA 系列支持 8 至 63 字节。仅使用测试密码。',
            '加密熱點預設密碼為 password12345。WEP 支援 5 或 13 位元組，WPA 系列支援 8 至 63 位元組。僅使用測試密碼。',
        ],
        Connected: ['已连接', '已連線'],
        Disconnected: ['未连接', '未連線'],
        Paired: ['已配对', '已配對'],
        Unpaired: ['未配对', '未配對'],
        Playing: ['播放中', '播放中'],
        'Test input': ['测试输入', '測試輸入'],
        'Forget pairing': ['清除配对', '清除配對'],
        Bluetooth: ['蓝牙', '藍牙'],
        'Advertising data': ['广播数据', '廣播資料'],
        'Radio group': ['无线分组', '無線群組'],
        Isolated: ['独立', '獨立'],
        Family: ['驱动系列', '驅動系列'],
        Security: ['加密方式', '加密方式'],
        'Company ID': ['公司编号', '公司編號'],
        'Service UUID': ['服务 UUID', '服務 UUID'],
        Band: ['频段', '頻段'],
        Channel: ['信道', '頻道'],
        Hidden: ['隐藏', '隱藏'],
        'RSSI affects signal reporting only. Use the adapter rate limit to control bandwidth.': [
            'RSSI 只影响客户机读取的信号强度。需要限制带宽时，请设置网卡速率上限。',
            'RSSI 只影響客體讀取的訊號強度。需要限制頻寬時，請設定網路卡速率上限。',
        ],
    };
    const lang = ['zh_CN', 'zh_TW'].indexOf(Proxmox.defaultLang);
    const catalog = globalThis.__proxmox_i18n_msgcat__;
    if (lang < 0 || !catalog || typeof globalThis.fnv31a !== 'function') {
        return;
    }
    for (const [message, labels] of Object.entries(messages)) {
        const key = globalThis.fnv31a(message);
        if (!catalog[key]?.[0]) {
            catalog[key] = [labels[lang]];
        }
    }
})();
