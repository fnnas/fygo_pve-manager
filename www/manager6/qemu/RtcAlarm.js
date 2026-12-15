Ext.define('PVE.qemu.RtcAlarm', {
    singleton: true,

    offsetSeconds(date) {
        // getTimezoneOffset() drops the seconds in historical local times.
        // setUTCFullYear also avoids Date.UTC's 1900 adjustment for years 0–99.
        const local = new Date(0);
        local.setUTCFullYear(date.getFullYear(), date.getMonth(), date.getDate());
        local.setUTCHours(date.getHours(), date.getMinutes(), date.getSeconds(), date.getMilliseconds());
        return (local - date) / 1000;
    },

    zone(date) {
        const offset = this.offsetSeconds(date);
        const minutes = Math.floor(Math.abs(offset) / 60) % 60;
        const seconds = Math.abs(offset) % 60;
        return '(UTC' + (offset < 0 ? '-' : '+') + Math.floor(Math.abs(offset) / 3600) +
            (minutes || seconds ? ':' + String(minutes).padStart(2, '0') : '') +
            (seconds ? ':' + String(seconds).padStart(2, '0') : '') + ')';
    },

    timestamp(seconds) {
        if (!Number.isFinite(seconds)) {
            return gettext('Cannot calculate');
        }
        const date = new Date(seconds * 1000);
        return Ext.Date.format(date, 'Y-m-d H:i:s') + ' ' + this.zone(date);
    },

    rule(state) {
        const { day, hour, minute, second } = state;
        if (![day, hour, minute, second].every((field) => field?.valid)) {
            return gettext('Invalid alarm registers');
        }
        if (!Number.isFinite(state['next-match'])) {
            return gettext('Cannot calculate');
        }
        const next = new Date(state['next-match'] * 1000);
        const offset = state['rtc-offset'] ?? 0;
        const shiftSeconds = this.offsetSeconds(next) - offset;
        const shift = Math.floor((shiftSeconds + (second.wildcard ? 0 : second.value)) / 60);
        const zone = this.zone(next);
        const suffix = second.wildcard ? gettext('Every second')
            : Ext.String.format(gettext('At second {0}'), Ext.Date.format(next, 's'));
        const everyHour = hour.wildcard;
        const first = (everyHour ? 0 : hour.value * 60) + (minute.wildcard ? 0 : minute.value);
        const last = first + (everyHour ? 23 * 60 : 0) + (minute.wildcard ? 59 : 0);
        // Anchor the entire window to the matching RTC day, even when the next
        // occurrence is already past a browser time zone transition.
        if ((first !== last || second.wildcard) && !(everyHour && day.wildcard && minute.wildcard)) {
            const start = Math.floor((state['next-match'] + offset) / 86400) * 86400 - offset;
            const from = start + first * 60 + (second.wildcard ? 0 : second.value);
            const to = start + last * 60 + (second.wildcard ? 59 : second.value);
            if ((second.wildcard && shiftSeconds % 60) ||
                this.offsetSeconds(new Date(from * 1000)) !== this.offsetSeconds(new Date(to * 1000))) {
                const calendar = day.wildcard ? gettext('Every day')
                    : Ext.String.format(gettext('Day {0} of each month'), day.value);
                const parts = [calendar, this.timestamp(from) + '–' + this.timestamp(to)];
                if (minute.wildcard && !second.wildcard) {
                    parts.push(gettext('Every minute'));
                } else if (!minute.wildcard && everyHour) {
                    parts.push(gettext('Every 60 minutes'));
                }
                return [...parts, suffix].join(' · ');
            }
        }
        // Midnight may move the first or last occurrence out of the original day.
        const offsetDay = (m) => {
            const delta = Math.floor((m + shift) / 1440);
            return delta ? ' (' + Ext.String.format(gettext('Day offset {0}'), (delta > 0 ? '+' : '') + delta) + ')' : '';
        };
        let time;
        if (minute.wildcard) {
            if (everyHour) {
                time = second.wildcard ? suffix : gettext('Every minute') + ' · ' + suffix;
            } else {
                // A fixed RTC hour can span two local hours in half-hour zones.
                time = this.clock(first + shift) + (day.wildcard ? '' : offsetDay(first)) + '–' +
                    this.clock(last + shift) + (day.wildcard ? '' : offsetDay(last)) + ' · ' + suffix;
            }
        } else {
            time = everyHour
                ? Ext.String.format(gettext('Every hour at minute {0}'), Ext.Date.format(next, 'i')) + ' · ' + suffix
                : second.wildcard ? Ext.Date.format(next, 'H:i') + ' · ' + suffix : Ext.Date.format(next, 'H:i:s');
        }
        if (day.wildcard) {
            return (everyHour ? '' : gettext('Every day') + ' ') + time + ' ' + zone;
        }
        const monthly = Ext.String.format(gettext('Day {0} of each month'), day.value);
        // Preserve the original day constraint when the conversion crosses midnight.
        // A shifted 31st must not be described as the first of every month.
        if (everyHour && shift) {
            return monthly + ' · ' + this.clock(first + shift) + offsetDay(first) + '–' + this.clock(last + shift) +
                offsetDay(last) + ' · ' + time + ' ' + zone;
        }
        return monthly + (minute.wildcard ? '' : offsetDay(first)) + ' ' + time + ' ' + zone;
    },

    clock(minutes) {
        return new Date(minutes * 60000).toISOString().slice(11, 16);
    },

    details(state) {
        const flag = (v) => v ? gettext('Enabled') : gettext('Disabled');
        const flags = [gettext('Alarm interrupt') + ' ' + flag(state.enabled)];
        if (state['pm1-enabled'] !== undefined) {
            flags.push(gettext('PM1 RTC wake') + ' ' + flag(state['pm1-enabled']));
        }
        const registers = ['day', 'hour', 'minute', 'second'].map((key) => {
            const field = state[key];
            if (!Number.isInteger(field?.raw)) {
                return '—';
            }
            const decoded = field.valid ? (field.wildcard ? '*' : field.value ?? '?') : '?';
            return '0x' + field.raw.toString(16).toUpperCase().padStart(2, '0') + ' (' + decoded + ')';
        });
        const format = [];
        if (state.binary !== undefined) {
            format.push(state.binary ? gettext('Binary') : 'BCD');
        }
        if (state['hour-24'] !== undefined) {
            format.push(state['hour-24'] ? gettext('24-hour') : gettext('12-hour'));
        }
        return [
            gettext('RTC time') + ' ' + this.timestamp(state['rtc-time']),
            gettext('Next match') + ' ' + this.timestamp(state['next-match']),
            gettext('Match rule') + ' ' + this.rule(state),
            flags.join(' · '),
            [...format, Ext.String.format(gettext('Registers: day {0}, hour {1}, minute {2}, second {3}'), ...registers)].join(' · '),
        ].join('\n');
    },
});
