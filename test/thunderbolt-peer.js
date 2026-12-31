// Run in a PVE test page. Keep Ext JS fields and validation, replace only peer requests.
async function testThunderboltPeer(nodename) {
    const api = PVE.qemu.ThunderboltPeerEdit;
    const request = api.request;
    const confirm = api.confirm;
    const watch = api.watch;
    const ports = [
        { host: 'thunderbolt0', port: 1, model: 'tb3-titan-ridge' },
        { host: 'thunderbolt0', port: 2, model: 'tb3-titan-ridge' },
        { host: 'thunderbolt1', port: 1, model: 'tb3-alpine-ridge' },
    ];
    const info = {
        vmid: 101,
        ports,
        digest: 'local',
        state: 'connected',
        value: 'host=thunderbolt0,port=2,vmid=102,remote-host=thunderbolt1,remote-port=1',
        remote: {
            vmid: 102,
            ports,
            digest: 'remote',
            id: 'tbpeer2',
            value: 'host=thunderbolt1,port=1,vmid=101,remote-host=thunderbolt0,remote-port=2',
        },
    };
    let saved,
        refresh,
        slow,
        w,
        checks = 0;
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
    const check = (value, reason) => {
        if (!value) {
            throw new Error(reason);
        }
        checks++;
    };
    const open = async (create = false) => {
        w = Ext.create('PVE.qemu.ThunderboltPeerEdit', {
            pveSelNode: { data: { node: nodename, vmid: 101 } },
            confid: create ? undefined : 'tbpeer0',
        });
        w.show();
        await new Promise((resolve) => setTimeout(resolve, 100));
        check(w.info && !w.destroyed, 'dialog loaded');
    };
    try {
        api.watch = (view, url, update) => {
            refresh = update;
        };
        const send = Proxmox.Utils.API2Request;
        try {
            Proxmox.Utils.API2Request = (options) => {
                check(!options.params && options.url.includes('peer-digest=remote'), 'DELETE uses query parameters');
                options.success({ result: { data: {} } });
            };
            await api.request('/test', 'DELETE', { digest: 'local', 'peer-digest': 'remote' });
        } finally {
            Proxmox.Utils.API2Request = send;
        }
        api.request = async (url, method = 'GET', params) => {
            if (method !== 'GET') {
                saved = { url, method, params };
                return {};
            }
            if (url.endsWith('/qemu')) {
                return [{ vmid: 101 }, { vmid: 102 }, { vmid: 103, template: 1 }, { vmid: 104 }];
            }
            if (url.endsWith('/104/tbpeer/ports')) {
                return new Promise((resolve) => {
                    slow = resolve;
                });
            }
            if (url.endsWith('/102/tbpeer/ports')) {
                return { ports, digest: 'remote' };
            }
            if (url.endsWith('/ports')) {
                return { ports, digest: 'local' };
            }
            return info;
        };
        await open();
        check(w.otherVM.readOnly && w.mode.readOnly, 'fixed peer and type');
        check(
            w.localPort.getValue() === '2' && w.remoteHost.getValue() === 'thunderbolt1',
            'read both sides',
        );
        w.localHost.setValue('thunderbolt1');
        check(w.localPort.getValue() === '1' && w.localPort.store.getCount() === 1, 'single port');
        w.remoteHost.setValue('thunderbolt0');
        w.remotePort.setValue('2');
        w.disconnect.setValue(true);
        await w.submit();
        check(
            saved.method === 'PUT' &&
                saved.params['remote-port'] === '2' &&
                saved.params.disconnected === 1,
            'paired save',
        );
        check(
            saved.params['peer-digest'] === 'remote' && saved.params.digest === 'local',
            'both digests',
        );
        await open(true);
        check(w.otherVM.store.getCount() === 2, 'exclude this VM and templates');
        w.otherVM.setValue('104');
        w.otherVM.setValue('102');
        await tick();
        slow({ ports: [ports[2]], digest: 'obsolete' });
        await tick();
        check(
            w.remoteInfo.digest === 'remote' && w.remoteHost.getValue() === 'thunderbolt0',
            'late reply cannot change selected VM',
        );
        w.mode.setValue('bridge');
        check(
            w.remoteHost.disabled && w.otherVM.disabled && !w.bridge.disabled,
            'host bridge fields',
        );
        w.mode.setValue('vm');
        check(!w.remoteHost.disabled && w.bridge.disabled, 'paired fields');
        w.close();
        await open();
        saved = undefined;
        refresh({ ...info, remote: { ...info.remote, digest: 'new' } });
        await w.submit();
        check(!saved && !w.destroyed, 'remote edit requires reload');
        w.close();
        info.state = 'mismatch';
        await open();
        api.confirm = async () => false;
        saved = undefined;
        await w.submit();
        check(!saved && !w.destroyed, 'repair needs confirmation');
        api.confirm = async () => true;
        await w.submit();
        check(saved.method === 'POST' && saved.url.endsWith('/repair'), 'explicit repair');
        info.state = 'pending';
        info.canRevert = 1;
        info.current = info.value;
        info.remote.current = info.remote.value;
        info.restart = [101, 102];
        await open();
        const status = w
            .query('displayfield')
            .find((f) => f.fieldLabel === gettext('Connection status'));
        check(
            status.getValue().includes('VM 101 ·') && status.getValue().includes('VM 102 ·'),
            'both current links',
        );
        w.close();
        check(
            api
                .renderPeer(info.value + ',disconnected=1', 'pending')
                .includes(gettext('Disconnected')),
            'pending disconnect is visible',
        );
        await api.change(nodename, 101, 'tbpeer0', info.value, true);
        check(
            saved.url.endsWith('/revert') && saved.params['peer-digest'] === 'remote',
            'paired revert',
        );
        saved = undefined;
        const stale = await api.change(nodename, 101, 'tbpeer0', 'obsolete').catch((e) => e);
        check(stale instanceof Error && !saved, 'refuse stale removal');
        await api.change(nodename, 101, 'tbpeer0', info.value);
        check(
            saved.method === 'DELETE' && saved.params['peer-digest'] === 'remote',
            'paired removal',
        );
        delete info.remote;
        delete info.restart;
        info.value = 'host=thunderbolt0,port=1,unpaired=1,disconnected=1';
        info.state = 'unpaired';
        await open();
        check(
            w.disconnect.getValue() && !w.otherVM.readOnly && w.mode.readOnly,
            'unpaired defaults',
        );
        w.otherVM.setValue('102');
        await tick();
        w.disconnect.setValue(false);
        await w.submit();
        check(
            saved.method === 'POST' &&
                saved.params.id === 'tbpeer0' &&
                saved.params.disconnected === 0 &&
                saved.params['peer-vmid'] === '102',
            're-pair the original slot',
        );
        info.value = 'host=thunderbolt0,port=1,bridge=vmbr0';
        info.state = 'connected';
        await open();
        check(w.mode.getValue() === 'bridge' && w.mode.readOnly, 'existing host bridge');
        w.bridge.store.loadData([{ iface: 'vmbr0' }, { iface: 'vmbr1' }]);
        w.bridge.setValue('vmbr1');
        w.disconnect.setValue(true);
        await w.submit();
        check(
            saved.method === 'PUT' &&
                saved.params.bridge === 'vmbr1' &&
                saved.params.disconnected === 1 &&
                !('peer-vmid' in saved.params),
            'host bridge edit and disconnect',
        );
        await api.change(nodename, 101, 'tbpeer0', info.value, true);
        check(
            saved.url.endsWith('/revert') && !('peer-digest' in saved.params),
            'host bridge revert',
        );
        return checks;
    } finally {
        if (w && !w.destroyed) {
            w.close();
        }
        api.request = request;
        api.confirm = confirm;
        api.watch = watch;
    }
}
