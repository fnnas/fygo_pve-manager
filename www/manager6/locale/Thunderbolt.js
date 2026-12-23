(() => {
    const translations = {
        zh_CN: {
            'Controller faults': '主控故障',
            'Clear reply rule': '清除响应规则',
            'Drop next control reply': '丢弃下一条控制响应',
            'Delay next control reply': '延迟下一条控制响应',
            'Reset host router': '复位主路由器',
            'Reset host interface': '复位主控接口',
            'This affects all ports on the controller. Unmount connected drives first.': '操作影响此主控的全部端口，请先卸载连接的磁盘。',
            'Rule matches / triggers': '规则匹配 / 触发',
            'Dropped / delayed / pending': '丢弃 / 延迟 / 等待中',
            'Router / interface resets': '路由器 / 接口复位',
            'Tunnel authorization': '隧道授权',
            'Guest approval': '客户机授权',
            'Boot ACL': '启动允许列表',
            'VirtIO-GPU secondary monitor': 'VirtIO-GPU 副屏',
            'Secondary resolution': '副屏分辨率',
            'Primary monitor': '主屏',
            'Open secondary monitor': '独立窗口查看副屏',
            'Allow pop-ups to open the secondary monitor.': '请允许弹出窗口以打开副屏。',
            'Waiting for secondary monitor': '等待副屏连接',
            'Auto refresh': '自动刷新',
            'Full screen': '全屏',
            'Read-only': '只读',
            'Simulate link failure': '模拟链路故障',
            'Recover link': '恢复链路',
            'Link speed': '链路速率',
            'Link mode': '链路模式',
            'Link failure': '链路故障',
            'Unmount all drives on this link first.': '请先卸载这条链路上的所有磁盘。',
            'Disconnect the link before changing its mode.': '切换速率或通道数前，请先断开链路。',
            'Connection location': '连接位置',
            'Motherboard': '主板',
            'Internal PCIe slot': '坞内 PCIe 插槽',
            'Disconnecting the dock removes this card from the guest. The VM reserves it until shutdown. Stop using the card before disconnecting.': '断开扩展坞时，客户机将移除此卡。虚拟机关机前仍会预留该设备。断开前请先停止使用。',
            'For Internet access, enable DHCP or configure an address, gateway and DNS on the guest Thunderbolt interface.':
                '如需联网，请在客户机的雷电接口上启用 DHCP，或配置 IP 地址、网关和 DNS。仅本地链路模式无法访问外网。',
            'Connection type': '连接类型',
            'Host bridge': '宿主机网桥',
            Thunderbolt: '雷电',
            'Thunderbolt Controller': '雷电主控',
            'Thunderbolt Dock': '雷电扩展坞',
            'Thunderbolt Bridge': '雷电网桥',
            'Local port': '本机端口',
            'Peer VM': '对端虚拟机',
            'Peer port': '对端端口',
            'No free USB4 port': '没有可用的 USB4 端口',
            'Check the peer configuration': '请检查对端配置',
            'Reserve the upstream port. Unmount disks in this dock and its downstream devices before disconnecting.':
                '保留上游端口。断开前请先在客户机中卸载此扩展坞和下游设备上的磁盘。',
            'Generic USB4': '通用 USB4',
            'Controller model': '主控型号',
            'Controller PCI ID ({0})': '主控 PCI ID（{0}）',
            'PCIe bridge ID ({0})': 'PCIe 桥 ID（{0}）',
            'Thunderbolt dock port': '雷电扩展坞端口',
            'Recommended default. Two virtual ports.\nConnects docks and multiple NVMe data disks, with dock cascading support.':
                '默认推荐。提供 2 个虚拟端口。\n可连接扩展坞和多块 NVMe 数据盘，也支持扩展坞级联。',
            'Two virtual ports.\nEmulates the Alder Lake-P integrated USB4 router and selected register behavior.':
                '提供 2 个虚拟端口。\n模拟 Alder Lake-P 集成主控的 USB4 路由器和部分寄存器行为。',
            'Two virtual ports.\nPresents the ASM4242 device identity to test guest driver detection.':
                '提供 2 个虚拟端口。\n呈现 ASM4242 设备标识，适合测试客户机驱动识别。',
            'Two virtual ports.\nEmulates the AMD Rembrandt USB4 host router.':
                '提供 2 个虚拟端口。\n模拟 AMD Rembrandt USB4 主路由器。',
            'Single-port Thunderbolt 3 controller emulating the low-power JHL6240.\nConnects one dock for testing early Thunderbolt 3 device detection.':
                '雷电 3 单口主控，模拟低功耗版 JHL6240。\n可直连 1 个扩展坞，适合测试早期雷电 3 设备识别。',
            'Dual-port Thunderbolt 3 controller emulating the JHL7540.\nConnects two docks for testing Titan Ridge firmware connection management.':
                '雷电 3 双口主控，模拟 JHL7540。\n可直连 2 个扩展坞，适合测试 Titan Ridge 的固件连接管理。',
            'Dual-port Thunderbolt 3 controller emulating the integrated Ice Lake controller.\nConnects two docks for testing integrated controller detection.':
                '雷电 3 双口主控，模拟 Ice Lake 平台集成的控制器。\n可直连 2 个扩展坞，适合测试集成式雷电 3 主控的识别。',
            'Upstream port': '上级设备端口',
            'No upstream connection': '空接',
            'Configured port': '已配置端口',
            'Dock port': '扩展坞端口',
            'Built-in NVMe': '内置 NVMe',
            'No free device slot': '没有可用的设备槽位',
            'Direct PCIe connection': '直接连接 PCIe',
        },
        zh_TW: {
            'Controller faults': '控制器故障',
            'Clear reply rule': '清除回應規則',
            'Drop next control reply': '捨棄下一筆控制回應',
            'Delay next control reply': '延遲下一筆控制回應',
            'Reset host router': '重設主機路由器',
            'Reset host interface': '重設主機介面',
            'This affects all ports on the controller. Unmount connected drives first.': '操作會影響此控制器的所有連接埠，請先卸載連接的磁碟。',
            'Rule matches / triggers': '規則符合 / 觸發',
            'Dropped / delayed / pending': '捨棄 / 延遲 / 等候中',
            'Router / interface resets': '路由器 / 介面重設',
            'Tunnel authorization': '隧道授權',
            'Guest approval': '客體授權',
            'Boot ACL': '開機允許清單',
            'VirtIO-GPU secondary monitor': 'VirtIO-GPU 副螢幕',
            'Secondary resolution': '副螢幕解析度',
            'Primary monitor': '主螢幕',
            'Open secondary monitor': '獨立視窗查看副螢幕',
            'Allow pop-ups to open the secondary monitor.': '請允許彈出視窗以開啟副螢幕。',
            'Waiting for secondary monitor': '等待副螢幕連線',
            'Auto refresh': '自動重新整理',
            'Full screen': '全螢幕',
            'Read-only': '唯讀',
            'Simulate link failure': '模擬鏈路故障',
            'Recover link': '恢復鏈路',
            'Link speed': '鏈路速率',
            'Link mode': '鏈路模式',
            'Link failure': '鏈路故障',
            'Unmount all drives on this link first.': '請先卸載這條鏈路上的所有磁碟。',
            'Disconnect the link before changing its mode.': '切換速率或通道數前，請先中斷鏈路。',
            'Connection location': '連接位置',
            'Motherboard': '主機板',
            'Internal PCIe slot': '擴充基座內部 PCIe 插槽',
            'Disconnecting the dock removes this card from the guest. The VM reserves it until shutdown. Stop using the card before disconnecting.': '中斷擴充基座時，客體將移除此卡。虛擬機關機前仍會保留裝置。中斷前請先停止使用。',
            'For Internet access, enable DHCP or configure an address, gateway and DNS on the guest Thunderbolt interface.':
                '如需連網，請在客體的雷電介面上啟用 DHCP，或設定 IP 位址、閘道和 DNS。僅本機連結模式無法存取網際網路。',
            'Connection type': '連線類型',
            'Host bridge': '主機網路橋接',
            Thunderbolt: 'Thunderbolt',
            'Thunderbolt Controller': 'Thunderbolt 控制器',
            'Thunderbolt Dock': 'Thunderbolt 擴充基座',
            'Thunderbolt Bridge': 'Thunderbolt 網路橋接',
            'Local port': '本機連接埠',
            'Peer VM': '對端虛擬機器',
            'Peer port': '對端連接埠',
            'No free USB4 port': '沒有可用的 USB4 連接埠',
            'Check the peer configuration': '請檢查對端設定',
            'Reserve the upstream port. Unmount disks in this dock and its downstream devices before disconnecting.':
                '保留上游連接埠。斷開前請先在客體中卸載此擴充基座和下游裝置上的磁碟。',
            'Generic USB4': '通用 USB4',
            'Controller model': '控制器型號',
            'Controller PCI ID ({0})': '控制器 PCI ID（{0}）',
            'PCIe bridge ID ({0})': 'PCIe 橋接器 ID（{0}）',
            'Thunderbolt dock port': 'Thunderbolt 擴充基座連接埠',
            'Recommended default. Two virtual ports.\nConnects docks and multiple NVMe data disks, with dock cascading support.':
                '預設推薦。提供 2 個虛擬連接埠。\n可連接擴充基座和多顆 NVMe 資料碟，也支援擴充基座串接。',
            'Two virtual ports.\nEmulates the Alder Lake-P integrated USB4 router and selected register behavior.':
                '提供 2 個虛擬連接埠。\n模擬 Alder Lake-P 整合控制器的 USB4 路由器與部分暫存器行為。',
            'Two virtual ports.\nPresents the ASM4242 device identity to test guest driver detection.':
                '提供 2 個虛擬連接埠。\n呈現 ASM4242 裝置識別資訊，適合測試客體驅動程式辨識。',
            'Two virtual ports.\nEmulates the AMD Rembrandt USB4 host router.':
                '提供 2 個虛擬連接埠。\n模擬 AMD Rembrandt USB4 主路由器。',
            'Single-port Thunderbolt 3 controller emulating the low-power JHL6240.\nConnects one dock for testing early Thunderbolt 3 device detection.':
                'Thunderbolt 3 單埠控制器，模擬低功耗版 JHL6240。\n可直連 1 個擴充基座，適合測試早期 Thunderbolt 3 裝置的辨識。',
            'Dual-port Thunderbolt 3 controller emulating the JHL7540.\nConnects two docks for testing Titan Ridge firmware connection management.':
                'Thunderbolt 3 雙埠控制器，模擬 JHL7540。\n可直連 2 個擴充基座，適合測試 Titan Ridge 的韌體連線管理。',
            'Dual-port Thunderbolt 3 controller emulating the integrated Ice Lake controller.\nConnects two docks for testing integrated controller detection.':
                'Thunderbolt 3 雙埠控制器，模擬 Ice Lake 平台的整合式控制器。\n可直連 2 個擴充基座，適合測試整合式 Thunderbolt 3 控制器的辨識。',
            'Upstream port': '上游裝置連接埠',
            'No upstream connection': '無上游連線',
            'Configured port': '已設定連接埠',
            'Dock port': '擴充基座連接埠',
            'Built-in NVMe': '內建 NVMe',
            'No free device slot': '沒有可用的裝置插槽',
            'Direct PCIe connection': '直接連接 PCIe',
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
