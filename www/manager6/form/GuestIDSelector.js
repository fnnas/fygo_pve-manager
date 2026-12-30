Ext.define('PVE.form.GuestIDSelector', {
    extend: 'Ext.form.field.Number',
    alias: 'widget.pveGuestIDSelector',

    allowBlank: false,

    minValue: 100,

    maxValue: 999999999,

    // Keep pasted fractions intact until validation instead of rounding to another VM.
    decimalPrecision: 30,

    validateExists: undefined,

    loadNextFreeID: false,

    guestType: undefined,

    validator: function (value) {
        var me = this;

        if (!Ext.isNumeric(value) || value < me.minValue || value > me.maxValue) {
            // check is done by ExtJS
            return true;
        }

        if (!Number.isInteger(Number(value))) {
            return gettext('Enter an integer.');
        }

        if (me.policyError || me.lookupError) {
            return me.policyError || me.lookupError;
        }

        if (me.validateExists === true && !me.exists) {
            return me.unknownID;
        }

        if (me.validateExists === false && me.exists) {
            return me.inUseID;
        }

        return true;
    },

    initComponent: function () {
        var me = this;
        var label = '{0} ID';
        var unknownID = gettext('This {0} ID does not exist');
        var inUseID = gettext('This {0} ID is already in use');
        var type = 'CT/VM';

        if (me.guestType === 'lxc') {
            type = 'CT';
        } else if (me.guestType === 'qemu') {
            type = 'VM';
        }

        me.label = Ext.String.format(label, type);
        me.unknownID = Ext.String.format(unknownID, type);
        me.inUseID = Ext.String.format(inUseID, type);

        Ext.apply(me, {
            fieldLabel: me.label,
            listeners: {
                change: function (field, newValue, oldValue) {
                    if (!Ext.isDefined(me.validateExists)) {
                        return;
                    }
                    if (me.policyBlankText !== undefined) {
                        me.blankText = me.policyBlankText;
                        delete me.policyBlankText;
                    }
                    const requestId = (me.idRequest = (me.idRequest ?? 0) + 1);
                    me.exists = undefined;
                    me.lookupError = undefined;
                    me.policyError = undefined;
                    const integer = Number.isInteger(newValue);
                    PVE.qemu.GroupPolicy.preview(me, integer ? newValue : undefined);
                    if (!integer || newValue < me.minValue || newValue > me.maxValue) {
                        return;
                    }
                    Proxmox.Utils.API2Request({
                        params: { vmid: newValue, ...PVE.qemu.GroupPolicy.idParams(me) },
                        url: '/cluster/nextid',
                        method: 'GET',
                        success: function (response, opts) {
                            if (me.destroyed || requestId !== me.idRequest) {
                                return;
                            }
                            me.exists = false;
                            me.validate();
                        },
                        failure: function (response, opts) {
                            if (me.destroyed || requestId !== me.idRequest) {
                                return;
                            }
                            const reason = response.result?.errors?.vmid;
                            if (reason === 'VMID outside allowed ranges') {
                                me.policyError ??= gettext('VMID outside allowed ranges');
                            } else if (reason === 'VM ' + newValue + ' already exists') {
                                me.exists = true;
                            } else {
                                me.lookupError = gettext(
                                    'Could not verify the guest ID. Try again.',
                                );
                            }
                            me.validate();
                        },
                    });
                },
            },
        });

        me.callParent();

        if (me.loadNextFreeID) {
            Proxmox.Utils.API2Request({
                url: '/cluster/nextid',
                params: PVE.qemu.GroupPolicy.idParams(me),
                method: 'GET',
                success: function (response, opts) {
                    if (!me.destroyed && !me.idRequest && !me.getRawValue()) {
                        me.setRawValue(response.result.data);
                        PVE.qemu.GroupPolicy.preview(me, response.result.data);
                    }
                },
                failure: function (response) {
                    if (
                        !me.destroyed &&
                        !me.idRequest &&
                        !me.getRawValue() &&
                        response.result?.errors?.vmid === 'No free VMID in allowed ranges'
                    ) {
                        const msg = gettext('No free VMID in allowed ranges');
                        me.policyBlankText = me.blankText;
                        me.blankText = msg;
                        me.markInvalid(msg);
                        const win = me.up('window');
                        if (win) {
                            PVE.qemu.GroupPolicy.banner(win, msg);
                        }
                    }
                },
            });
        }
    },
});
