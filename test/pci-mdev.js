// Run against a fresh PCI editor in a test PVE page with one free dock slot.
// Use local profile data and close the editor without saving.
window.testDockMDev = function (win) {
    const field = (name) => win.down(`[name=${name}]`);
    const mapping = field('mapping');
    const mdev = field('mdev');
    const position = field('position');
    const slot = position.store.getAt(1).get('key');
    const check = (condition, message) => {
        if (!condition) {
            throw new Error(message);
        }
    };
    const requested = [];
    mdev.updateProxy = () => requested.push(mdev.pciIdOrMapping);
    mapping.store.loadData([
        { id: 'GPU-A', mdev: 1 },
        { id: 'GPU-B', mdev: 1 },
        { id: 'NIC', mdev: 0 },
    ]);
    const selectProfile = () => {
        mdev.store.loadData([{ type: 'shared-type', available: 1 }]);
        mdev.setValue('shared-type');
    };
    mapping.setValue('GPU-A');
    selectProfile();
    position.setValue(slot);
    check(!mdev.disabled && mdev.getValue() === 'shared-type', 'moving to dock');
    position.setValue('board');
    check(mdev.getValue() === 'shared-type', 'moving to motherboard');
    position.setValue(slot);
    mapping.setValue('GPU-B');
    check(!mdev.getValue() && !mdev.store.getCount(), 'old profile while loading');
    selectProfile();
    mapping.setValue('NIC');
    check(mdev.disabled && !mdev.getValue() && !mdev.store.getCount(), 'ordinary device');
    mapping.setValue('GPU-B');
    check(requested.join() === 'GPU-A,GPU-B,GPU-B', 'reload after switching back');
    check(!mdev.disabled && !mdev.getValue(), 'no implicit profile reuse');
    // The local combo normally never queries a second time after a failed load.
    const store = mdev.getStore();
    const load = store.load;
    let retries = 0;
    try {
        store.load = () => retries++;
        mdev.fireEvent('beforequery', { combo: mdev, forceAll: false });
        check(!retries, 'typing does not retry');
        mdev.fireEvent('beforequery', { combo: mdev, forceAll: true });
        check(retries === 1, 'opening the empty list retries');
        mdev.fireEvent('expand', mdev);
        check(retries === 2, 'keyboard expansion retries without a query');
        selectProfile();
        mdev.fireEvent('beforequery', { combo: mdev, forceAll: true });
        check(retries === 2, 'loaded list is reused');
    } finally {
        store.load = load;
    }
    return true;
};

// Use a fresh editor for a raw PCI device and close it without saving.
window.testPCISlotSelection = function (win) {
    const host = win.down('[name=host]');
    const warning = win.down('#iommuwarning');
    const panel = host.up('inputpanel');
    const store = host.getStore();
    store.loadData([
        { id: '0000:00:1f.5', iommugroup: 0 },
        { id: '0000:00:1f.3', iommugroup: 0 },
        { id: '0000:02:00.0', iommugroup: 0 },
        { id: '0000:02:01.0', iommugroup: 1 },
        { id: '0000:02:01.1', iommugroup: 1 },
        { id: '0000:02:02.0', iommugroup: -1 },
    ]);
    const check = (id, shared) => {
        host.setValue(id);
        if (warning.isVisible() !== shared) {
            throw new Error('incorrect IOMMU warning for ' + id);
        }
    };
    check('0000:02:01.0', false);
    check('0000:02:00.0', true);
    check('0000:02:02.0', false);
    store.filterBy((rec) => rec.data.id === '0000:00:1f.5');
    check('0000:00:1f.5', true);
    if (panel.getController().firstFunction('0000:00:1f')?.data.id !== '0000:00:1f.3') {
        throw new Error('filtered picker changed the first available function');
    }
    return true;
};

// Open two editors for a mapped device before running this test.
window.testPCIEditorIsolation = function (first, second) {
    const source = (win, value) => win.query('radiofield').find((r) => r.inputValue === value);
    const mapped = source(first, 'mapped');
    if (!mapped.getValue() || mapped.getName() === source(second, 'mapped').getName()) {
        throw new Error('opening another PCI editor changed the source selection');
    }
    source(second, 'raw').setValue(true);
    if (!mapped.getValue() || mapped.isDirty()) {
        throw new Error('changing the second editor also changed the first one');
    }
    return true;
};

// Run in a test editor, without submitting. Simulate a new PCI inventory on reload.
window.testPCIInventory = function (win) {
    const host = win.down('[name=host]');
    const all = win.down('[name=multifunction]');
    const panel = host.up('inputpanel');
    const store = host.getStore();
    const warning = win.down('#iommuwarning');
    const check = (ok, message) => {
        if (!ok) {
            throw new Error(message);
        }
    };
    const refresh = (ids) => {
        store.loadData(ids.map((id) => ({ id, iommugroup: id.endsWith('.3') ? 2 : 7 })));
        store.fireEvent('load', store, store.getRange(), true);
    };
    const slot = '0000:00:1f';
    const first = slot + '.3';
    const second = slot + '.4';
    const other = '0000:01:00.0';
    const load = (value) => {
        panel.setVMConfig({ machine: 'q35', [panel.confid]: value });
        panel.getViewModel().notify();
    };
    refresh([first, second, other]);
    load(slot);
    check(all.getValue() && warning.isVisible(), 'shared group on a later function');
    all.setValue(false);
    check(!warning.isVisible(), 'only the first function is selected');
    refresh([second, other]);
    check(!host.isValid() && host.getValue() === first, 'missing single function');
    all.setValue(true);
    refresh([second, other]);
    check(host.getValue() === second && !host.isDirty(), 'updated whole-slot representative');
    refresh([first, second, other]);
    const list = second + ';' + first;
    load(list);
    check(host.isValid() && all.disabled, 'explicit function list');
    check(win.getValues()[panel.confid] === list, 'preserve order');
    refresh([first, other]);
    check(!host.isValid(), 'missing list member');
    return true;
};
