Ext.define('PVE.qemu.SecondaryMonitor', {
    singleton: true,

    open: function (url, vmid) {
        const win = window.open('', '_blank', 'popup,width=1024,height=640');
        if (!win) {
            Ext.Msg.alert(gettext('Error'), gettext('Allow pop-ups to open the secondary monitor.'));
            return;
        }
        win.document.title = vmid + ' · ' + gettext('VirtIO-GPU secondary monitor');
        win.document.body.style.cssText = 'margin:0;height:100vh';
        const stop = this.render(win.document.body, url);
        const close = () => win.close();
        window.addEventListener('pagehide', close);
        win.addEventListener('pagehide', () => {
            stop();
            window.removeEventListener('pagehide', close);
        }, { once: true });
    },

    render: function (target, url) {
        const doc = target.ownerDocument;
        const root = doc.createElement('div');
        root.style.cssText = 'height:100%;width:100%;background:black;color:white;display:flex;flex-direction:column';
        const bar = doc.createElement('div');
        bar.style.cssText = 'padding:6px;background:#333;display:flex;align-items:center;gap:10px;font:14px sans-serif';
        const status = doc.createElement('span');
        status.textContent = gettext('Loading...');
        const full = doc.createElement('button');
        full.textContent = gettext('Full screen');
        full.hidden = !doc.fullscreenEnabled;
        full.onclick = () => {
            const change = doc.fullscreenElement ? doc.exitFullscreen() : root.requestFullscreen();
            change.catch((err) => Ext.Msg.alert(gettext('Error'), Ext.String.htmlEncode(err.message)));
        };
        const image = doc.createElement('img');
        image.style.cssText = 'flex:1;min-height:0;width:100%;object-fit:contain';
        image.hidden = true;
        bar.append(full, status);
        root.append(bar, image);
        target.append(root);
        let timer;
        let stopped = false;
        let pending = false;
        const poll = () => {
            if (stopped || pending || doc.hidden || !root.isConnected || !root.offsetWidth) {
                return;
            }
            pending = true;
            Proxmox.Utils.API2Request({
                url,
                method: 'GET',
                timeout: 10000,
                success: (response) => {
                    if (!stopped) {
                        image.src = 'data:image/png;base64,' + response.result.data.png;
                        image.hidden = false;
                    }
                },
                failure: (response) => {
                    if (!stopped) {
                        image.hidden = true;
                        const message = response.result?.message;
                        status.textContent = message?.trim() === 'Thunderbolt display is disconnected'
                            ? gettext('Thunderbolt display is disconnected')
                            : message || gettext('Waiting for secondary monitor');
                    }
                },
                callback: () => {
                    pending = false;
                },
            });
        };
        image.onload = () => {
            status.textContent = image.naturalWidth + ' × ' + image.naturalHeight +
                ' · ' + gettext('Read-only') + ' · ' + gettext('Auto refresh');
        };
        // One in-flight frame per viewer. No requests while hidden.
        timer = window.setInterval(poll, 1000);
        poll();
        return () => {
            stopped = true;
            window.clearInterval(timer);
            root.remove();
        };
    },
});

Ext.define('PVE.noVncConsole', {
    extend: 'Ext.panel.Panel',
    alias: 'widget.pveNoVncConsole',

    nodename: undefined,
    vmid: undefined,
    cmd: undefined,

    consoleType: undefined, // lxc, kvm, shell, cmd
    xtermjs: false,

    layout: 'fit',
    border: false,

    initComponent: function () {
        var me = this;

        if (!me.nodename) {
            throw 'no node name specified';
        }

        if (!me.consoleType) {
            throw 'no console type specified';
        }

        if (!me.vmid && me.consoleType !== 'shell' && me.consoleType !== 'cmd') {
            throw 'no VM ID specified';
        }

        // always use same iframe, to avoid running several noVnc clients
        // at same time (to avoid performance problems)
        var box = Ext.create('Ext.ux.IFrame', { itemid: 'vncconsole', flex: 1 });

        let warning = Ext.create('Ext.Component', {
            userCls: 'pmx-hint',
            padding: 5,
            hidden: true,
            style: {
                'text-align': 'center',
            },
            html: gettext(
                'Application container detected - console might not be fully functional.',
            ),
        });

        const items = [warning, box];
        let checkDisplay;
        if (me.consoleType === 'kvm' && !me.xtermjs) {
            const url = '/nodes/' + me.nodename + '/qemu/' + me.vmid + '/hardware/thunderbolt/display';
            const screen = Ext.create('Ext.Component', { hidden: true, flex: 1 });
            items.push(screen);
            let stop;
            me.tbar = {
                layout: { overflowHandler: 'scroller' },
                hidden: true,
                items: [
                    {
                        xtype: 'proxmoxKVComboBox', itemId: 'monitorChoice', width: 230,
                        value: 'primary', editable: false, allowBlank: false,
                        comboItems: [['primary', gettext('Primary monitor')],
                            ['secondary', gettext('VirtIO-GPU secondary monitor')]],
                        listeners: {
                            change: (_field, value) => {
                                const primary = value !== 'secondary';
                                stop?.();
                                stop = undefined;
                                box.setVisible(primary);
                                screen.setVisible(!primary);
                                if (!primary) {
                                    stop = PVE.qemu.SecondaryMonitor.render(screen.el.dom, url);
                                }
                            },
                        },
                    },
                    {
                        text: gettext('Open secondary monitor'), iconCls: 'fa fa-external-link',
                        handler: () => PVE.qemu.SecondaryMonitor.open(url, me.vmid),
                    },
                ],
            };
            checkDisplay = () => {
                const show = (enabled) => {
                    if (me.destroyed) {
                        return;
                    }
                    if (!enabled) {
                        me.down('#monitorChoice').setValue('primary');
                    }
                    me.down('toolbar').setVisible(enabled);
                };
                // Console-only users can request frames without VM.Audit.
                if (!Ext.state.Manager.get('GuiCap')?.vms?.['VM.Audit']) {
                    show(true);
                    return;
                }
                Proxmox.Utils.API2Request({
                    url: '/nodes/' + me.nodename + '/qemu/' + me.vmid + '/config',
                    method: 'GET',
                    params: { current: 1 },
                    success: ({ result }) => show([0, 1].some((index) =>
                        /(?:^|,)display-port=0*[12](?:,|$)/u.test(result.data['thunderbolt' + index] ?? ''),
                    )),
                    failure: () => show(false),
                });
            };
            me.on('beforedestroy', () => stop?.());
        }
        var type = me.xtermjs ? 'xtermjs' : 'novnc';
        Ext.apply(me, {
            layout: {
                type: 'vbox',
                align: 'stretch',
            },
            items,
            listeners: {
                activate: function () {
                    checkDisplay?.();
                    let sp = Ext.state.Manager.getProvider();
                    if (Ext.isFunction(me.beforeLoad)) {
                        me.beforeLoad();
                    }
                    let queryDict = {
                        console: me.consoleType, // kvm, lxc, upgrade or shell
                        vmid: me.vmid,
                        node: me.nodename,
                        cmd: me.cmd,
                        'cmd-opts': me.cmdOpts,
                        resize: sp.get('novnc-scaling', 'scale'),
                    };
                    queryDict[type] = 1;
                    PVE.Utils.cleanEmptyObjectKeys(queryDict);
                    var url = '/?' + Ext.Object.toQueryString(queryDict);
                    box.load(url);
                },
            },
        });

        me.callParent();

        // check for app container
        if (me.consoleType === 'lxc') {
            Proxmox.Utils.API2Request({
                url: `/nodes/${me.nodename}/lxc/${me.vmid}/config`,
                success: function (response) {
                    let consoleMode = response?.result?.data?.cmode;
                    let entryPoint = response?.result?.data?.entrypoint;
                    let customEntryPoint = entryPoint !== undefined && entryPoint !== '/sbin/init';

                    if (customEntryPoint && consoleMode === 'console') {
                        warning.setVisible(true);
                        setTimeout(() => {
                            warning.setVisible(false);
                        }, 8_000);
                    }
                },
            });
        }

        me.on('afterrender', function () {
            box.focus();
        });
    },

    reload: function () {
        // reload IFrame content to forcibly reconnect VNC/xterm.js to VM
        var box = this.down('[itemid=vncconsole]');
        box.getWin().location.reload();
    },
});
