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
        'Structured decoding': ['结构化解析', '結構化解析'],
        'Not configured': ['未配网', '尚未設定網路'],
        'Network configured': ['已配网，未初始化', '已設定網路，尚未初始化'],
        Initialized: ['已初始化', '已初始化'],
        'Bound to another user': ['已被其他用户绑定', '已被其他使用者綁定'],
        'Network prefix': ['网络名前缀', '網路名稱前綴'],
        'Advertising header': ['广播协议头', '廣播協定標頭'],
        'Service type': ['服务类型', '服務類型'],
        'Peripheral popup': ['外设弹框', '周邊裝置彈窗'],
        'Device type': ['设备类型', '裝置類型'],
        'Reserved bits': ['保留位', '保留位元'],
        'Reserved byte': ['保留字节', '保留位元組'],
        'Device information': ['设备信息', '裝置資訊'],
        'Model ID': ['型号 ID', '型號 ID'],
        'Device ID': ['设备 ID', '裝置 ID'],
        'IP encoding': ['IP 编码', 'IP 編碼'],
        'Port selector': ['端口选择器', '連接埠選擇器'],
        'Unknown TLV': ['未知 TLV', '未知 TLV'],
        'Short form': ['短格式', '短格式'],
        'Long form': ['长格式', '長格式'],
        'Encoding': ['编码格式', '編碼格式'],
        'Length': ['数据长度', '資料長度'],
        'NAS data': ['NAS 业务数据', 'NAS 業務資料'],
        'Unexpected NAS data (0x12)': ['重复或位置错误的 NAS 业务数据 (0x12)', '重複或位置錯誤的 NAS 業務資料 (0x12)'],
        'Network address': ['网络地址', '網路位址'],
        'Complete local name': ['完整设备名称', '完整裝置名稱'],
        'Scan response': ['扫描响应', '掃描回應'],
        'Continuation': ['续传数据', '續傳資料'],
        'Raw data': ['原始数据', '原始資料'],
        'Copy JSON': ['复制 JSON', '複製 JSON'],
        'Copied': ['已复制', '已複製'],
        'Copy failed': ['复制失败', '複製失敗'],
        'Collapse all': ['全部折叠', '全部摺疊'],
        'Expand all': ['全部展开', '全部展開'],
        'Truncated data': ['数据截断', '資料截斷'],
        'Invalid UTF-8': ['无效 UTF-8', '無效 UTF-8'],
        'Invalid IP format or length': ['IP 编码或长度异常', 'IP 編碼或長度異常'],
        'Invalid length': ['长度异常', '長度異常'],
        'Unsupported version': ['不支持的版本', '不支援的版本'],
        'Reserved': ['保留', '保留'],
        'Not specified': ['未指定', '未指定'],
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
