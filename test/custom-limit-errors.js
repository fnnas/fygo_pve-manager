// Run on a PVE page in zh_CN, zh_TW and English. No requests or VM changes.
function testCustomLimitErrors() {
    const utils = Proxmox.Utils;
    const nested =
        'failed to update VM 100: 400 Parameter verification failed. disk: Group policy max-disk-bytes: 71940702208 exceeds 34359738368 memory: Group policy max-memory: 4096 exceeds 1024';
    const fields = {
        disk: 'Group policy max-disk-bytes: 37580963840 exceeds 34359738368',
        memory: 'Group policy max-memory: 4096 exceeds 1024',
    };
    const result = { message: 'Parameter verification failed.', status: 400, errors: fields };
    // The extjs API returns a Perl exception with a trailing newline.
    const wire = { ...result, message: result.message + '\n', status: '400' };
    const original = JSON.stringify(result);
    const direct = utils.extractRequestError(result, true);
    const wrapped = utils.extractRequestError({ message: nested, status: 500 }, true);
    const check = (ok, label) => {
        if (!ok) {
            throw new Error(label);
        }
    };
    const request = utils.API2Request;
    const policy = PVE.qemu.GroupPolicy;
    for (const ids of [[], ['permitted']]) {
        const form = Ext.create('Ext.form.Panel', {
            items: [
                { xtype: 'radiofield', name: 'type', inputValue: 'raw' },
                { xtype: 'combobox', name: 'host', store: ['old'], value: 'old' },
                { xtype: 'radiofield', name: 'type', inputValue: 'mapped', checked: true },
                { xtype: 'combobox', name: 'mapping', store: ['permitted', 'other'] },
            ],
        });
        try {
            policy.restrictDevices(form, 'pci', ids);
            const host = form.down('[name=host]');
            const mapping = form.down('[name=mapping]');
            check(host.readOnly && !host.isValid(), 'blocked raw selector');
            check(Boolean(mapping.readOnly) === !ids.length, 'mapped selector availability');
            check(mapping.getStore().getCount() === ids.length, 'visible mappings');
        } finally {
            form.destroy();
        }
    }
    const reduction = policy.changedValues(
        { memory: '512', delete: 'allow-ksm,balloon,shares' },
        { memory: '384', delete: 'balloon,shares,allow-ksm' },
    );
    check(reduction.memory === '384' && !reduction.delete, 'only lower memory');
    const cpu = policy.changedValues(
        { cores: '4', cpu: 'host', numa: 0, delete: 'cpuunits' },
        { cores: '2', cpu: 'host', numa: 0, delete: 'cpuunits,vcpus' },
    );
    check(
        cpu.cores === '2' && cpu.delete === 'vcpus' && !('cpu' in cpu) && !('numa' in cpu),
        'keep intentional CPU deletion without defaults',
    );
    const confirm = Ext.Msg.confirm;
    let sent, grid, editor;
    try {
        utils.API2Request = (args) => {
            sent = args;
        };
        const id = Ext.create('PVE.form.GuestIDSelector', {
            guestType: 'qemu',
            validateExists: false,
        });
        try {
            id.setValue(123.001);
            check(!id.isValid() && !sent, 'fractional ID does not query another VM');
            id.setValue(123);
            sent.failure({ status: 503 });
            check(!id.isValid() && !id.exists && id.lookupError, 'failed lookup is not occupied');
            id.setValue(124);
            sent.failure({ result: { errors: { vmid: 'VM 124 already exists' } } });
            check(id.exists && !id.lookupError, 'occupied ID');
            id.setValue(125);
            sent.success({});
            check(id.isValid() && !id.exists, 'free ID after error');
        } finally {
            id.destroy();
        }
        const subject = '@test-group';
        grid = Ext.create('PVE.dc.CustomLimits');
        grid.policy = { groups: { [subject]: { 'max-disk-bytes': '1' } }, digest: 'test' };
        grid.store.loadData([{ subject }]);
        const row = grid.store.first();
        grid.editRule(true, row);
        editor = Ext.WindowManager.getActive();
        const disk = editor.down('[name=max-disk-bytes]');
        check(disk.isValid() && disk.getValue() * 2 ** 30 === 1, 'minimum byte quota');
        for (const key of ['max-vcpus', 'max-memory']) {
            const integer = editor.down('[name=' + key + ']');
            integer.setValue(42.7);
            check(!integer.isValid() && integer.getValue() === 42.7, 'fractional ' + key);
        }
        const summary = PVE.qemu.GroupPolicy.summary({
            usage: { 'max-disk-bytes': 134217728 },
            limits: { 'max-disk-bytes': '134217727' },
        });
        check(summary.includes('134217728 B / 134217727 B'), 'one byte over quota');
        editor.destroy();
        grid.getSelectionModel().select(row);
        Ext.Msg.confirm = (title, text, callback) => callback('yes');
        grid.query('button')
            .find((b) => b.text === gettext('Remove'))
            .handler();
        const query = Ext.Object.fromQueryString(sent.url.split('?')[1]);
        check(
            sent.method === 'DELETE' &&
                !sent.params &&
                query.subject === subject &&
                query.digest === grid.policy.digest,
            'bodyless rule deletion',
        );
    } finally {
        utils.API2Request = request;
        Ext.Msg.confirm = confirm;
        editor?.destroy();
        grid?.destroy();
    }
    check(original === JSON.stringify(result), 'raw result mutated');
    const unrelated = utils.extractRequestError(
        { message: 'Other error', errors: { disk: '<tag>' } },
        true,
    );
    check(unrelated === 'Other error<br><br><b>disk</b>: &lt;tag&gt;', 'unrelated error changed');
    if (!['zh_CN', 'zh_TW'].includes(Proxmox.defaultLang)) {
        check(wrapped === nested + ' (500)' && direct.includes(fields.memory), 'non-Chinese UI');
        return;
    }
    check(utils.extractRequestError(wire, true) === direct, 'wire status and trailing newline');
    for (const volume of [
        'fast-disk:124/vm-124-disk-1.qcow2',
        'usb1:vm-124-disk-1',
        'memory:124/a',
    ]) {
        const failure = utils.extractRequestError(
            {
                message: "cannot determine virtual size of '" + volume + "'",
                status: 500,
            },
            true,
        );
        check(failure.includes(volume) && !failure.includes('<br>'), 'storage name ' + volume);
    }
    const traditional = Proxmox.defaultLang === 'zh_TW';
    for (const [message, size] of [
        [direct, 35],
        [wrapped, 67],
    ]) {
        const lines = message.split('<br>');
        check(
            lines.at(-2).includes(size + ' GiB') && lines.at(-2).includes('32 GiB'),
            'disk units',
        );
        check(
            lines.at(-1).includes('4096 MiB') && lines.at(-1).includes('1024 MiB'),
            'memory units',
        );
        check(message.includes(traditional ? '記憶體' : '内存'), 'wrong language');
        check(message.includes('(400)') && !message.includes('Group policy'), 'field summary');
    }
    check(wrapped.includes('100') && wrapped.includes('(500)'), 'outer VM context');
    const popup = Ext.Msg.alert('Task failed', wrapped);
    try {
        check(popup.title === gettext('Task failed'), 'localized progress dialog');
    } finally {
        popup.hide();
    }
    const task = utils.format_task_status('TASK ERROR: ' + nested);
    check(
        task.includes('67 GiB') && task.includes('1024 MiB') && !task.includes('TASK ERROR'),
        'task list',
    );
    const errors = [
        'Group policy max-vcpus: 12 exceeds 4',
        'Device mapping is not allowed by group policy',
        'Only changes reducing group policy violations are allowed',
        'VMID outside allowed ranges',
        'No free VMID in allowed ranges',
        'VM 200 outside group policy',
        "invalid VMID range '200-100'",
        'missing VMID range',
        'invalid pci mapping ID',
        'invalid usb mapping ID',
        'invalid group policy version',
        'policies changed, reload first',
        'unknown subject',
        "cannot determine virtual size of 'local:<test>'",
        "cannot determine allocation size of 'virtio1'",
        "cannot parse 'scsi1' for group policy",
        "unknown backup size for 'sata0'",
        'Use a VMA or PBS backup to restore a VM subject to custom limits.',
    ];
    for (const message of errors) {
        const output = utils.extractRequestError({ message }, true);
        check(/[\u4e00-\u9fff]/.test(output) && !output.includes('<test>'), message);
    }
    const precise = utils.extractRequestError(
        {
            message: 'Group policy max-disk-bytes: 34359738369 exceeds 34359738368',
        },
        true,
    );
    check(precise.includes('32 GiB 1 B'), 'one byte over quota');
    const schema = PVE.qemu.CustomLimitErrors.ruleError({
        result: {
            status: 400,
            message: 'Parameter verification failed.',
            errors: {
                'max-memory': 'value must have a minimum value of 16',
                'max-vcpus': "type check ('integer') failed - got 'x'",
                comment: 'value may only be 512 characters long',
            },
        },
    });
    check(
        schema.includes('16') && schema.includes('512') && !/max-|value|type check/.test(schema),
        'rule editor',
    );
    for (const prefix of [
        'clone failed:',
        'start failed:',
        'unable to restore VM 100 -',
        'unable to create VM 100 -',
    ]) {
        const message =
            prefix +
            ' 400 Parameter verification failed. usb1: Device mapping is not allowed by group policy';
        const output = utils.extractRequestError({ message, status: 500 }, true);
        check(
            !output.includes(prefix) && output.includes('usb1') && output.includes('Mapping.Use'),
            prefix,
        );
    }
    const permission = utils.extractRequestError(
        { message: 'Permission check failed (VM 200 outside group policy)', status: 403 },
        true,
    );
    check(
        permission.includes('200') &&
            permission.includes('403') &&
            !permission.includes('Permission check'),
        'range',
    );
    const store = Ext.create('Proxmox.data.ObjectStore', {
        url: '/api2/json/nodes/pve/tasks/UPID/status',
        rows: { exitstatus: { defaultValue: 'unknown' } },
    });
    try {
        store.loadData([{ key: 'exitstatus', value: nested }]);
        store.fireEvent('load', store, store.getRange(), true);
        const status = store.getById('exitstatus').get('value');
        check(status.includes('67 GiB') && status.includes('1024 MiB'), 'task progress');
    } finally {
        store.destroy();
    }
    const form = Ext.create('Ext.form.Panel', {
        renderTo: document.body,
        items: [{ xtype: 'numberfield', name: 'memory' }],
    });
    try {
        form.getForm().markInvalid(fields);
        check(form.down('numberfield').getActiveError().includes('4096 MiB'), 'field tooltip');
    } finally {
        form.destroy();
    }
}
