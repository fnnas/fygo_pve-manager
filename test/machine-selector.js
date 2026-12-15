// Run in a test PVE page with the node's machines API data. No guest configuration is written.
async function testMachineWizard(nodename) {
    const wizard = Ext.create('PVE.qemu.CreateWizard', { nodename });
    const waitFor = async (condition, message) => {
        for (let i = 0; i < 100; i++) {
            if (condition()) {
                return;
            }
            await new Promise((resolve) => setTimeout(resolve, 80));
        }
        throw new Error(message);
    };
    try {
        wizard.show();
        const tabs = wizard.down('#wizcontent');
        const next = wizard.down('#next');
        const system = wizard.down('pveQemuSystemPanel');
        const machine = system.down('[name=machine]');
        const picker = system.down('pveQemuCustomMachineSelector');
        wizard.down('[name=name]').setValue('wizard-test');
        await waitFor(() => !next.disabled, 'general step');
        next.el.dom.click();
        const media = tabs
            .getActiveTab()
            .query('radio')
            .find((r) => r.inputValue === 'none');
        media.setValue(true);
        await waitFor(() => !next.disabled, 'OS step');
        next.el.dom.click();
        for (const type of ['__default__', 'q35', '__default__']) {
            machine.setValue(type);
            system.getViewModel().notify();
            await waitFor(() => !next.disabled && picker.disabled, type);
            if (wizard.getValues().name !== 'wizard-test' || wizard.getValues().custom_machine) {
                throw new Error('unexpected wizard values');
            }
            next.el.dom.click();
            await waitFor(() => tabs.getActiveTab().isXType('pveMultiHDPanel'), 'disks step');
            wizard.down('#back').el.dom.click();
            await waitFor(() => tabs.getActiveTab() === system, 'back to system');
            machine.setValue('__custom__');
            system.getViewModel().notify();
            await waitFor(() => !picker.disabled && next.disabled, 'require a custom model');
        }
    } finally {
        wizard.destroy();
    }
}

async function testMachineSelector(entries) {
    const check = (value, message) => {
        if (!value) {
            throw new Error(message);
        }
    };
    const node = 'test-machine-selector';
    const boards = entries.filter((entry) => entry.type === 'custom');
    const api = Proxmox.Utils.API2Request;
    const win = Ext.create('Ext.window.Window', {
        width: 450,
        items: { xtype: 'form', items: { xtype: 'pveMachineInputPanel' } },
    });
    try {
        let pending;
        Proxmox.Utils.API2Request = (opts) => {
            pending = opts;
        };
        PVE.qemu.Board.remember(boards, node);
        win.show();
        const panel = win.down('pveMachineInputPanel');
        const versions = panel.lookup('version').getStore();
        versions.load = versions.reload = () => versions;
        panel.setValues({
            machine: 'azw-me-pro-6+pve0,viommu=intel,aw-bits=48',
            arch: 'x86_64',
            nodename: node,
            isWindows: false,
        });
        panel.setAdvancedVisible(true);
        const flush = () => panel.getViewModel().notify();
        flush();
        const picker = panel.lookup('customMachine');
        const model = picker.getComponent('model');
        const iommu = panel.lookup('viommu');
        const type = panel.lookup('machine');
        const value = () => panel.getValues().machine;
        const selected = () => PVE.Parser.parsePropertyString(value(), 'type');
        const choices = () =>
            iommu
                .getStore()
                .getRange()
                .map((rec) => rec.get('key'))
                .join();
        pending.success({ result: { data: boards } });
        flush();
        check(model.getValue() === 'azw-me-pro-6' && selected()['aw-bits'] === '48', 'edit');
        check(panel.query('[name=viommu]').length === 1 && iommu.isVisible(), 'one vIOMMU');
        const vendor = picker.getComponent('vendor');
        const series = picker.getComponent('series');
        const candidates = () =>
            model
                .getStore()
                .getRange()
                .map((rec) => rec.id)
                .sort()
                .join();
        const pro = 'azw-me-pro-2,azw-me-pro-4,azw-me-pro-6';
        check(candidates() === pro, 'edit scope');
        model.doQuery('me');
        check(candidates() === pro, 'search within series');
        model.collapse();
        model.expand();
        check(candidates() === pro, 'keyboard reopen');
        model.collapse();
        vendor.clearValue();
        check(model.getStore().getCount() === boards.length, 'global search');
        vendor.setValue('AZW');
        check(
            model
                .getStore()
                .getRange()
                .every((rec) => rec.data.brand === 'AZW'),
            'vendor scope',
        );
        series.setValue('me-pro');
        check(candidates() === pro, 'series scope');
        for (const entry of boards) {
            model.setValue(entry.id);
            flush();
            const expected = boards
                .filter(
                    ({ profile }) =>
                        profile.smbios.manufacturer === entry.profile.smbios.manufacturer &&
                        profile.series.id === entry.profile.series.id,
                )
                .map((board) => board.id)
                .sort()
                .join();
            check(candidates() === expected, 'model scope ' + entry.id);
            const conf = selected();
            check(
                model.isValid() &&
                    conf.type === entry.id &&
                    conf.viommu === 'intel' &&
                    conf['aw-bits'] === '48' &&
                    Object.keys(conf).length === 3,
                entry.id,
            );
            check(choices() === '__default__,intel,virtio', 'Q35 options ' + entry.id);
        }
        type.setValue('q35');
        flush();
        check(selected().viommu === 'intel' && selected()['aw-bits'] === '48', 'keep Intel');
        type.setValue('__default__');
        flush();
        check(choices() === '__default__,virtio' && !value(), 'drop Intel on i440fx');
        iommu.setValue('virtio');
        type.setValue('__custom__');
        flush();
        check(selected().viommu === 'virtio' && !selected()['aw-bits'], 'clear address width');
        iommu.setValue('__default__');
        check(value() === model.getValue(), 'default omitted');
        picker.setNodename('stale');
        const stale = pending;
        picker.setNodename(node);
        const fallback = {
            id: 'other-board',
            type: 'custom',
            profile: {
                name: 'other-board',
                base: 'i440fx',
                devices: [],
                smbios: { manufacturer: 'Other', product: 'New' },
            },
        };
        pending.success({ result: { data: [fallback] } });
        stale.success({ result: { data: boards } });
        flush();
        check(
            value() === fallback.id && choices() === '__default__,virtio',
            'fallback and stale response',
        );
        picker.setNodename('empty');
        pending.success({ result: { data: [] } });
        check(!model.isValid(), 'empty node');
        picker.setNodename('failed');
        pending.failure();
        check(!model.isValid(), 'request failure');
        return boards.length;
    } finally {
        Proxmox.Utils.API2Request = api;
        win.destroy();
    }
}
