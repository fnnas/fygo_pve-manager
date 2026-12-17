(() => {
    const translations = {
        zh_CN: {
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
            'PCIe bridge ID (Titan Ridge compatibility) {0}':
                'PCIe 桥 ID（Titan Ridge 兼容）{0}',
            'Thunderbolt dock port': '雷电扩展坞端口',
            'Recommended default. Two virtual ports.\nConnects docks and multiple NVMe data disks, with dock cascading support.':
                '默认推荐。提供 2 个虚拟端口。\n可连接扩展坞和多块 NVMe 数据盘，也支持扩展坞级联。',
            'Two virtual ports.\nEmulates the Alder Lake-P integrated USB4 router and selected register behavior.\nExposes the generic QEMU USB4 device identity.':
                '提供 2 个虚拟端口。\n模拟 Alder Lake-P 集成主控的 USB4 路由器和部分寄存器行为。\n向客户机呈现通用 QEMU USB4 设备标识。',
            'Two virtual ports.\nPresents the ASM4242 device identity to test guest driver detection.':
                '提供 2 个虚拟端口。\n呈现 ASM4242 设备标识，适合测试客户机驱动识别。',
            'Two virtual ports.\nEmulates an AMD USB4 router identity and uses the generic QEMU USB4 PCI device ID.':
                '提供 2 个虚拟端口。\n模拟 AMD USB4 路由器标识，主控在 PCI 设备列表中仍显示为通用 QEMU USB4。',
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
            'PCIe bridge ID (Titan Ridge compatibility) {0}':
                'PCIe 橋接器 ID（Titan Ridge 相容）{0}',
            'Thunderbolt dock port': 'Thunderbolt 擴充基座連接埠',
            'Recommended default. Two virtual ports.\nConnects docks and multiple NVMe data disks, with dock cascading support.':
                '預設推薦。提供 2 個虛擬連接埠。\n可連接擴充基座和多顆 NVMe 資料碟，也支援擴充基座串接。',
            'Two virtual ports.\nEmulates the Alder Lake-P integrated USB4 router and selected register behavior.\nExposes the generic QEMU USB4 device identity.':
                '提供 2 個虛擬連接埠。\n模擬 Alder Lake-P 整合控制器的 USB4 路由器與部分暫存器行為。\n向客體呈現通用 QEMU USB4 裝置識別資訊。',
            'Two virtual ports.\nPresents the ASM4242 device identity to test guest driver detection.':
                '提供 2 個虛擬連接埠。\n呈現 ASM4242 裝置識別資訊，適合測試客體驅動程式辨識。',
            'Two virtual ports.\nEmulates an AMD USB4 router identity and uses the generic QEMU USB4 PCI device ID.':
                '提供 2 個虛擬連接埠。\n模擬 AMD USB4 路由器的識別資訊，控制器在 PCI 裝置清單中仍顯示為通用 QEMU USB4。',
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
