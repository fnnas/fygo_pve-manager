(() => {
    const translations = {
        zh_CN: {
            'Disconnecting the UPS while on battery power may cause the guest to shut down automatically.':
                '使用电池供电时断开 UPS，可能触发客户机自动关机。',
            'USB UPS': 'USB 不间断电源',
            'Utility power available': '市电供电',
            'Running on battery': '电池供电',
            'Battery charging': '电池充电',
            'Remaining battery capacity (%)': '剩余电量（%）',
            'Output load (%)': '输出负载（%）',
            'Estimated battery runtime (s)': '预计电池续航（秒）',
            'Low battery threshold (%)': '低电量阈值（%）',
            'UPS identity changes take effect after a restart.':
                'UPS 标识信息在关机重开后生效。',
        },
        zh_TW: {
            'Disconnecting the UPS while on battery power may cause the guest to shut down automatically.':
                '使用電池供電時中斷 UPS 連線，可能觸發客體自動關機。',
            'USB UPS': 'USB 不斷電系統',
            'Utility power available': '市電供電',
            'Running on battery': '電池供電',
            'Battery charging': '電池充電',
            'Remaining battery capacity (%)': '剩餘電量（%）',
            'Output load (%)': '輸出負載（%）',
            'Estimated battery runtime (s)': '預估電池續航（秒）',
            'Low battery threshold (%)': '低電量門檻（%）',
            'UPS identity changes take effect after a restart.':
                'UPS 識別資訊在關機重開後生效。',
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
