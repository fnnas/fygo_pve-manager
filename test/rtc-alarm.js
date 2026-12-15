// Run in a PVE browser session with the time zone set by the test harness.
function testRtcAlarm(zone) {
    const rtc = PVE.qemu.RtcAlarm;
    const check = (ok, msg) => {
        if (!ok) {
            throw new Error(msg);
        }
    };
    const fixed = (value) => ({ valid: true, value, raw: value, wildcard: false });
    const any = { valid: true, wildcard: true, raw: 0xc0 };
    const alarm = {
        'rtc-time': Date.UTC(2028, 2, 11, 12) / 1000,
        'next-match': Date.UTC(2028, 2, 12, 10) / 1000,
        'rtc-offset': 0,
        'hour-24': true,
        binary: true,
        enabled: false,
        day: fixed(12),
        hour: fixed(10),
        minute: fixed(0),
        second: fixed(0),
    };
    const dates = {
        UTC: ['12:00:00 (UTC+0)', '10:00:00 (UTC+0)'],
        'Asia/Shanghai': ['20:00:00 (UTC+8)', '18:00:00 (UTC+8)'],
        'Asia/Kolkata': ['17:30:00 (UTC+5:30)', '15:30:00 (UTC+5:30)'],
        'America/New_York': ['07:00:00 (UTC-5)', '06:00:00 (UTC-4)'],
        'America/St_Johns': ['08:30:00 (UTC-3:30)', '07:30:00 (UTC-2:30)'],
    };
    const details = rtc.details(alarm);
    const [before, after] = dates[zone];
    check(details.includes('2028-03-11 ' + before), details);
    check(details.includes('2028-03-12 ' + after), details);
    check(rtc.rule(alarm).includes(after), details);
    check(!details.includes('PM1') && details.includes('0x0A'), details);
    check(rtc.rule({ ...alarm, day: any, hour: any, minute: any, second: any })
        .includes(gettext('Every second')), 'all fields wildcard');
    check(rtc.rule({ ...alarm, minute: any }).includes('–'), 'hour window');
    check(rtc.rule({ ...alarm, second: { valid: false } }) === gettext('Invalid alarm registers'), 'invalid seconds');
    check(rtc.timestamp(undefined) === gettext('Cannot calculate'), 'missing clock');
    const offline = rtc.details({
        ...alarm, 'rtc-time': undefined, 'next-match': undefined, 'hour-24': false, binary: false,
        day: any, hour: { ...fixed(14), raw: 0x82 }, minute: { valid: false, raw: 0x6a },
    });
    check(['0xC0 (*)', '0x82 (14)', '0x6A (?)', '0x00 (0)'].every((v) => offline.includes(v)), offline);
    if (zone === 'America/New_York') {
        const spring = { ...alarm, hour: any, minute: fixed(15) };
        for (const h of [0, 8, 23]) {
            const rule = rtc.rule({ ...spring, 'next-match': Date.UTC(2028, 2, 12, h, 15) / 1000 });
            check(rule.includes('2028-03-11 19:15:00 (UTC-5)–2028-03-12 19:15:00 (UTC-4)'), rule);
        }
        const fall = { ...spring, day: fixed(5), second: any, 'next-match': Date.UTC(2028, 10, 5, 6, 15) / 1000 };
        const rule = rtc.rule(fall);
        check(rule.includes('2028-11-04 20:15:00 (UTC-4)–2028-11-05 18:15:59 (UTC-5)'), rule);
    }
    if (zone === 'Asia/Shanghai') {
        const first = Date.UTC(1899, 0, 1) / 1000;
        const historical = { ...alarm, 'next-match': first + 59, day: fixed(1), hour: fixed(0),
            minute: any, second: fixed(59) };
        if (new Date(first * 1000).getSeconds() === 43) {
            check(rtc.timestamp(first) === '1899-01-01 08:05:43 (UTC+8:05:43)', 'historical seconds');
            check(rtc.rule(historical).includes('08:06–09:05'), 'historical minute carry');
        }
        const end = { ...alarm, day: fixed(31), hour: fixed(23), 'next-match': Date.UTC(2028, 0, 31, 23) / 1000 };
        check(rtc.details(end).includes('2028-02-01 07:00:00 (UTC+8)'), 'month rollover');
        check(rtc.rule(end).includes('+1'), 'preserve the original monthly constraint');
    }
    return zone;
}
