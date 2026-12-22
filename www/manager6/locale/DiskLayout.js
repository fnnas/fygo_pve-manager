(function () {
    const translations = {
        zh_CN: {
            Preformat: '预格式化',
            Initialization: '初始化方式',
            'Leave blank': '不初始化',
            'Format without a partition table': '整盘格式化（不分区）',
            End: '结束',
            'File system': '文件系统',
            'Volume label': '卷标',
            'Partition name': '分区名',
            'Do not format': '不格式化',
            'Read-only': '只读',
            Experimental: '实验性',
            Legacy: '旧版',
            Partition: '分区',
            'Examples: 1MiB, 16GiB, 50%. Use 100% for all remaining space.':
                '示例：1MiB、16GiB、50%。结束位置填 100% 使用剩余空间。',
            Specify: '指定方式',
            'End or size': '结束位置或大小',
            'Partition type': '分区类型',
            'MBR type code': 'MBR 类型码',
            'Logical partition': '逻辑分区',
            'Active partition': '活动分区',
            'Use MiB, GiB or a percentage.': '请使用 MiB、GiB 或百分比。',
            'Formatter unavailable on this node': '此节点缺少格式化工具',
            'Invalid or too long volume label': '卷标无效或过长',
            'Btrfs requires at least 16 MiB': 'Btrfs 至少需要 16 MiB 空间',
            'Minimum size': '最小容量',
            'Unsupported file system size or sector size': '文件系统不支持此容量或扇区大小',
            'Partition table limit exceeded.': '超出分区表限制。',
            'Overlapping, empty or out-of-range partition.': '分区重叠、为空或越界。',
            'Group logical partitions together and leave 1 MiB before each one.':
                '逻辑分区应连续排列，每个逻辑分区前预留 1 MiB。',
            'MBR permits four primary entries including the extended partition and one active primary.':
                'MBR 最多 4 个主分区（含扩展分区），仅可激活一个主分区。',
            'Invalid partition type.': '分区类型无效。',
            'Invalid partition name.': '分区名无效。',
            'The new disk will be left blank.': '新硬盘将保持空白。',
            'Disk initialization tools unavailable on this node.':
                '此节点缺少磁盘初始化工具或 FUSE。',
            'Preformatting is unavailable for ZNS and NVMe metadata.':
                '启用 ZNS 或 NVMe 元数据时无法预格式化。',
            'Add a partition.': '请添加分区。',
            'Unallocated and reserved': '未分配及保留空间',
            'Extended partition': '扩展分区',
            'The file system will use the entire disk without a partition table.':
                '文件系统将直接使用整块硬盘，不创建分区表。',
            'Read-only images include a directory and readme.txt.':
                '只读镜像包含同名目录及 readme.txt 说明文件。',
            Logical: '逻辑',
            Primary: '主分区',
        },
        zh_TW: {
            Preformat: '預先格式化',
            Initialization: '初始化方式',
            'Leave blank': '不初始化',
            'Format without a partition table': '整顆磁碟格式化（不分割）',
            End: '結束',
            'File system': '檔案系統',
            'Volume label': '磁碟區標籤',
            'Partition name': '分割區名稱',
            'Do not format': '不格式化',
            'Read-only': '唯讀',
            Experimental: '實驗性',
            Legacy: '舊版',
            Partition: '分割區',
            'Examples: 1MiB, 16GiB, 50%. Use 100% for all remaining space.':
                '範例：1MiB、16GiB、50%。結束位置填 100% 使用剩餘空間。',
            Specify: '指定方式',
            'End or size': '結束位置或大小',
            'Partition type': '分割區類型',
            'MBR type code': 'MBR 類型碼',
            'Logical partition': '邏輯分割區',
            'Active partition': '使用中分割區',
            'Use MiB, GiB or a percentage.': '請使用 MiB、GiB 或百分比。',
            'Formatter unavailable on this node': '此節點缺少格式化工具',
            'Invalid or too long volume label': '磁碟區標籤無效或過長',
            'Btrfs requires at least 16 MiB': 'Btrfs 至少需要 16 MiB 空間',
            'Minimum size': '最小容量',
            'Unsupported file system size or sector size': '檔案系統不支援此容量或磁區大小',
            'Partition table limit exceeded.': '超出分割表限制。',
            'Overlapping, empty or out-of-range partition.': '分割區重疊、為空或超出範圍。',
            'Group logical partitions together and leave 1 MiB before each one.':
                '邏輯分割區應連續排列，每個邏輯分割區前預留 1 MiB。',
            'MBR permits four primary entries including the extended partition and one active primary.':
                'MBR 最多 4 個主要分割區（含延伸分割區），僅可啟用一個主要分割區。',
            'Invalid partition type.': '分割區類型無效。',
            'Invalid partition name.': '分割區名稱無效。',
            'The new disk will be left blank.': '新磁碟將保持空白。',
            'Disk initialization tools unavailable on this node.':
                '此節點缺少磁碟初始化工具或 FUSE。',
            'Preformatting is unavailable for ZNS and NVMe metadata.':
                '啟用 ZNS 或 NVMe 中繼資料時無法預先格式化。',
            'Add a partition.': '請新增分割區。',
            'Unallocated and reserved': '未分配及保留空間',
            'Extended partition': '延伸分割區',
            'The file system will use the entire disk without a partition table.':
                '檔案系統將直接使用整顆磁碟，不建立分割表。',
            'Read-only images include a directory and readme.txt.':
                '唯讀映像包含同名目錄及 readme.txt 說明檔。',
            Logical: '邏輯',
            Primary: '主要分割區',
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
