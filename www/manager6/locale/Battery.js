(() => {
    const translations = {
        zh_CN: {
            'Use up to five digits from 0 to 65535.':
                '请输入 0 到 65535 之间的整数，最多五位。',
            'Use a multiple of 10 mWh.':
                '容量必须是 10 mWh 的整数倍。',
            'Design capacity at this voltage exceeds 65534 mAh.':
                '按当前电压换算，设计容量超过 65534 mAh。',
            Battery: '电池',
            'Battery interface': '电池接口',
            'ACPI Control Method Battery': 'ACPI 控制方法电池',
            'Smart Battery System (SBS)': '智能电池系统（SBS）',
            'Design capacity (mWh)': '设计容量（mWh）',
            'Full charge capacity (mWh)': '满充容量（mWh）',
            'Remaining capacity (mWh)': '剩余容量（mWh）',
            'Battery status': '电池状态',
            Discharging: '放电中',
            Charging: '充电中',
            'Charge or discharge rate (mW)': '充电或放电功率（mW）',
            'Battery voltage (mV)': '电池电压（mV）',
            'Battery chemistry': '电池化学类型',
            'Battery interface and identity changes take effect after a restart.':
                '电池接口和标识信息在关机重开后生效。',
            'Smart batteries use a numeric serial number and capacities in multiples of 10 mWh.':
                '智能电池使用数字序列号，容量必须是 10 mWh 的整数倍。',
            'Some SBS drivers refresh design and full charge capacities only after reconnecting the battery.':
                '部分 SBS 驱动需要断开并重新接入电池，才会刷新设计容量和满充容量。',
        },
        zh_TW: {
            'Use up to five digits from 0 to 65535.':
                '請輸入 0 到 65535 之間的整數，最多五位。',
            'Use a multiple of 10 mWh.':
                '容量必須是 10 mWh 的整數倍。',
            'Design capacity at this voltage exceeds 65534 mAh.':
                '依目前電壓換算，設計容量超過 65534 mAh。',
            Battery: '電池',
            'Battery interface': '電池介面',
            'ACPI Control Method Battery': 'ACPI 控制方法電池',
            'Smart Battery System (SBS)': '智慧電池系統（SBS）',
            'Design capacity (mWh)': '設計容量（mWh）',
            'Full charge capacity (mWh)': '滿充容量（mWh）',
            'Remaining capacity (mWh)': '剩餘容量（mWh）',
            'Battery status': '電池狀態',
            Discharging: '放電中',
            Charging: '充電中',
            'Charge or discharge rate (mW)': '充電或放電功率（mW）',
            'Battery voltage (mV)': '電池電壓（mV）',
            'Battery chemistry': '電池化學類型',
            'Battery interface and identity changes take effect after a restart.':
                '電池介面與識別資訊在關機重開後生效。',
            'Smart batteries use a numeric serial number and capacities in multiples of 10 mWh.':
                '智慧電池使用數字序號，容量必須為 10 mWh 的整數倍。',
            'Some SBS drivers refresh design and full charge capacities only after reconnecting the battery.':
                '部分 SBS 驅動程式需要斷開並重新接入電池，才會重新整理設計容量和滿充容量。',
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
