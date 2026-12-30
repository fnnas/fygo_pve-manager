(() => {
    const translations = {
        zh_CN: {
            'The value cannot be negative': '不能输入负数。',
            'Clone failed': '克隆失败',
            'Start failed': '启动失败',
            'Policy revision': '规则版本',
            'Enter a value of at least {0}.': '输入值不能小于 {0}。',
            'Enter at most {0} characters.': '最多可输入 {0} 个字符。',
            'This field is required': '此项必填。',
            'Enter an integer.': '请输入整数。',
            'Could not verify the guest ID. Try again.': '无法校验客户机编号，请重试。',
            'Invalid rule value': '规则参数无效。',
            'Permission denied': '权限不足',
            'Custom limit validation failed': '自定义限制校验失败',
            'Failed to update VM {0}': '更新虚拟机 {0} 失败',
            'Failed to create VM {0}': '创建虚拟机 {0} 失败',
            'Failed to restore VM {0}': '恢复虚拟机 {0} 失败',
            'Failed to clone VM {0}': '克隆虚拟机 {0} 失败',
            'Failed to start VM {0}': '启动虚拟机 {0} 失败',
            'Task failed': '任务失败',
            'Total disk size {0} exceeds the limit of {1}.': '磁盘总容量为 {0}，超过上限 {1}。',
            'Memory of {0} MiB exceeds the limit of {1} MiB.': '内存为 {0} MiB，超过上限 {1} MiB。',
            'The total of {0} threads exceeds the limit of {1}.': '总线程数为 {0}，超过上限 {1}。',
            'Device mapping is not allowed by group policy':
                '不允许直通该设备。请检查映射白名单和 Mapping.Use 权限。',
            'Only changes reducing group policy violations are allowed':
                '当前配置超限，仅允许降低超限项或移除不允许的设备。',
            'VM {0} is outside the allowed ranges.': '虚拟机 {0} 不在允许的编号范围内。',
            'VMID outside allowed ranges': '虚拟机编号不在允许范围内。',
            'No free VMID in allowed ranges': '允许范围内没有可用的虚拟机编号。',
            'Invalid VMID range {0}': '虚拟机编号范围“{0}”无效。',
            'missing VMID range': '请填写虚拟机编号范围。',
            'Invalid {0} mapping ID': '{0} 映射 ID 无效。',
            'invalid group policy version': '自定义限制配置版本无效。',
            'policies changed, reload first': '限制规则已被修改，请刷新列表后重试。',
            'unknown subject': '用户或组不存在，或该账号不受限制。',
            'Cannot determine the virtual size of {0}.': '无法确定卷 {0} 的虚拟容量。',
            'Cannot determine the allocation size of {0}.': '无法确定磁盘 {0} 的分配容量。',
            'Cannot parse {0} for quota calculation.':
                '无法解析磁盘 {0} 的配置，无法核算磁盘总容量。',
            'Unknown backup size for {0}.': '无法确定磁盘 {0} 的备份容量。',
            'Use a VMA or PBS backup to restore a VM subject to custom limits.':
                '受自定义限制的虚拟机请使用 VMA 或 PBS 备份恢复。',
            'CPU sockets': '处理器插槽数',
            'Online vCPUs': '在线虚拟处理器数',
            'Virtual machine ID': '虚拟机编号',
            'Exempt from custom limits': '不受自定义限制',
            'Rule exists, edit it in the list': '已配置，请在列表中编辑',
            'No matching entries': '没有匹配的记录',
            'Custom Limits': '自定义限制',
            'VMID ranges': 'VMID 范围',
            'Invalid VMID range': 'VMID 范围无效',
            'User/Group': '用户或组',
            'Total threads': '总线程数',
            'Total disk size': '磁盘总容量',
            'Allow mapped {0} devices': '允许直通已映射的 {0} 设备',
            'Restrictions never grant access. Explicit VM permissions outside the ranges remain unchanged.':
                '限制不会授予权限。范围外单独授权的虚拟机仍按原生权限管理。',
            'Per VM. Unused disks count towards the total. Overlapping limits use the lowest value.':
                '按单台虚拟机计算，未使用的磁盘也计入总容量。多条限制重叠时取最小值。',
            'Only listed mappings with Mapping.Use are allowed.':
                '仅可使用白名单内且具有 Mapping.Use 权限的映射。',
            'Allowed mappings': '可用映射',
            'Reduce usage before starting the VM.': '当前配置超限，需先降配再启动。',
            Unavailable: '不可用',
            Passthrough: '设备直通',
        },
        zh_TW: {
            'The value cannot be negative': '不能輸入負數。',
            'Clone failed': '複製失敗',
            'Start failed': '啟動失敗',
            'Policy revision': '規則版本',
            'Enter a value of at least {0}.': '輸入值不可小於 {0}。',
            'Enter at most {0} characters.': '最多可輸入 {0} 個字元。',
            'This field is required': '此欄位為必填。',
            'Enter an integer.': '請輸入整數。',
            'Could not verify the guest ID. Try again.': '無法驗證客戶機編號，請重試。',
            'Invalid rule value': '規則參數無效。',
            'Permission denied': '權限不足',
            'Custom limit validation failed': '自訂限制驗證失敗',
            'Failed to update VM {0}': '更新虛擬機 {0} 失敗',
            'Failed to create VM {0}': '建立虛擬機 {0} 失敗',
            'Failed to restore VM {0}': '還原虛擬機 {0} 失敗',
            'Failed to clone VM {0}': '複製虛擬機 {0} 失敗',
            'Failed to start VM {0}': '啟動虛擬機 {0} 失敗',
            'Task failed': '工作失敗',
            'Total disk size {0} exceeds the limit of {1}.': '磁碟總容量為 {0}，超過上限 {1}。',
            'Memory of {0} MiB exceeds the limit of {1} MiB.':
                '記憶體為 {0} MiB，超過上限 {1} MiB。',
            'The total of {0} threads exceeds the limit of {1}.':
                '總執行緒數為 {0}，超過上限 {1}。',
            'Device mapping is not allowed by group policy':
                '不允許直通此裝置。請檢查對應允許清單及 Mapping.Use 權限。',
            'Only changes reducing group policy violations are allowed':
                '目前設定超限，僅允許降低超限項目或移除不允許的裝置。',
            'VM {0} is outside the allowed ranges.': '虛擬機 {0} 不在允許的編號範圍內。',
            'VMID outside allowed ranges': '虛擬機編號不在允許範圍內。',
            'No free VMID in allowed ranges': '允許範圍內沒有可用的虛擬機編號。',
            'Invalid VMID range {0}': '虛擬機編號範圍「{0}」無效。',
            'missing VMID range': '請填寫虛擬機編號範圍。',
            'Invalid {0} mapping ID': '{0} 對應 ID 無效。',
            'invalid group policy version': '自訂限制設定版本無效。',
            'policies changed, reload first': '限制規則已被修改，請重新整理清單後再試。',
            'unknown subject': '使用者或群組不存在，或此帳號不受限制。',
            'Cannot determine the virtual size of {0}.': '無法確認磁碟區 {0} 的虛擬容量。',
            'Cannot determine the allocation size of {0}.': '無法確認磁碟 {0} 的配置容量。',
            'Cannot parse {0} for quota calculation.':
                '無法解析磁碟 {0} 的設定，無法計算磁碟總容量。',
            'Unknown backup size for {0}.': '無法確認磁碟 {0} 的備份容量。',
            'Use a VMA or PBS backup to restore a VM subject to custom limits.':
                '受自訂限制的虛擬機請使用 VMA 或 PBS 備份還原。',
            'CPU sockets': '處理器插槽數',
            'Online vCPUs': '線上虛擬處理器數',
            'Virtual machine ID': '虛擬機編號',
            'Exempt from custom limits': '不受自訂限制',
            'Rule exists, edit it in the list': '已設定，請在清單中編輯',
            'No matching entries': '沒有符合的記錄',
            'Custom Limits': '自訂限制',
            'VMID ranges': 'VMID 範圍',
            'Invalid VMID range': 'VMID 範圍無效',
            'User/Group': '使用者或群組',
            'Total threads': '總執行緒數',
            'Total disk size': '磁碟總容量',
            'Allow mapped {0} devices': '允許直通已對應的 {0} 裝置',
            'Restrictions never grant access. Explicit VM permissions outside the ranges remain unchanged.':
                '限制不會授予權限。範圍外單獨授權的虛擬機仍依原生權限管理。',
            'Per VM. Unused disks count towards the total. Overlapping limits use the lowest value.':
                '依單台虛擬機計算，未使用的磁碟也計入總容量。多條限制重疊時取最小值。',
            'Only listed mappings with Mapping.Use are allowed.':
                '僅可使用允許清單內且具有 Mapping.Use 權限的對應。',
            'Allowed mappings': '可用對應',
            'Reduce usage before starting the VM.': '目前設定超限，請先降低配置再啟動。',
            Unavailable: '無法使用',
            Passthrough: '裝置直通',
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
