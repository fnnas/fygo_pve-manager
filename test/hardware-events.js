// Run on an isolated, rendered Hardware Simulation panel with synthetic history.
async function testBeeperEventStream(panel) {
    const original = Proxmox.Utils.API2Request;
    const Audio = window.AudioContext;
    const alert = Ext.Msg.alert;
    const alerts = [];
    let closed = 0;
    let clock = 0;
    const button = panel.query('button').find((b) => b.text === gettext('Listen to beeper'));
    const pending = [];
    const parameter = () => ({
        queue: [],
        times: [],
        setValueAtTime(v, time) { this.queue.push(v); this.times.push(time); },
        cancelScheduledValues() { this.queue.length = 0; this.times.length = 0; },
    });
    const gain = parameter();
    const frequency = parameter();
    const nextQuery = async () => {
        for (let n = 0; n < 40 && !pending.length; n++) {
            await new Promise((resolve) => setTimeout(resolve, 25));
        }
        const query = pending.shift();
        if (!query) {
            throw new Error('no speaker event request');
        }
        return query;
    };
    const feed = async (instance, latest, value) => {
        const query = await nextQuery();
        const items = value ? [{ value, time: latest * 10 }] : [];
        query.success({ result: { data: { instance, latest, cursor: latest, items } } });
        return query.params.after;
    };
    try {
        window.AudioContext = class {
            get currentTime() { return clock; }
            createOscillator() { return { frequency, start() {}, connect() {} }; }
            createGain() { return { gain, connect() {} }; }
            resume() { return Promise.resolve(); }
            close() { closed++; }
        };
        Ext.Msg.alert = (title, message) => alerts.push(message);
        let speakerRemoved = false;
        Proxmox.Utils.API2Request = (options) => {
            if (options.url.endsWith('/events') && options.params.device === 'speaker') {
                pending.push(options);
            } else if (speakerRemoved && options.url.endsWith('/hardware')) {
                const capabilities = { alarm: { type: 'rtc', device: 'rtc' } };
                options.success({ result: { data: { running: 1, capabilities } } });
            } else if (speakerRemoved && options.url.endsWith('/status')) {
                options.success({ result: { data: { alarm: { enabled: 0 } } } });
            } else {
                return original(options);
            }
        };
        button.toggle(true);
        await feed('a', 5);
        await feed('a', 6, 600);
        if (!gain.queue.length || frequency.queue[0] !== 600) {
            throw new Error('speaker did not schedule a tone');
        }
        clock = 1.25;
        const items = [{ time: 120, value: 0 }, { time: 800, value: 900 }, { time: 890, value: 0 }];
        (await nextQuery()).success({ result: { data: { instance: 'a', latest: 9, cursor: 9, items } } });
        const [, stop, start, end] = gain.times;
        if (stop !== clock || start < clock || Math.round((end - start) * 1000) !== 90) {
            throw new Error('late event batch extended the old tone or silenced the short pulse');
        }
        const first = await nextQuery();
        const count = first.params.limit;
        const cursor = 9 + count;
        const latest = cursor + 1;
        const burst = Array.from({ length: count }, (_, i) => ({ value: 800 + i, time: 1000 + i }));
        const waits = [];
        const defer = Ext.defer;
        try {
            Ext.defer = (fn, ms) => waits.push({ fn, ms });
            first.success({ result: { data: { instance: 'a', items: burst, latest, cursor } } });
            if (waits.length !== 1 || waits[0].ms >= 250) {
                throw new Error('paused while a speaker page was still pending');
            }
            waits[0].fn();
            const last = pending.shift();
            const tail = [{ time: 1000 + count, value: 0 }];
            last.success({ result: { data: { instance: 'a', items: tail, latest, cursor: latest } } });
            if (last.params.after !== cursor || waits.length !== 2 || waits[1].ms !== 250) {
                throw new Error('wrong speaker cursor or poll delay after draining the backlog');
            }
        } finally {
            Ext.defer = defer;
        }
        waits[1].fn();
        const nextTone = async (seq, time) => {
            const pair = [{ time, value: 680 }, { time: time + 120, value: 0 }];
            const data = { instance: 'a', latest: seq, cursor: seq, items: pair };
            (await nextQuery()).success({ result: { data } });
            return gain.times.slice(-2);
        };
        const [queued] = await nextTone(latest + 2, 2700);
        if (Math.round((queued - start) * 1000) !== 1900) {
            throw new Error('changed the spacing of tones still queued for playback');
        }
        clock = 5;
        const [resumed, stoppedAt] = await nextTone(latest + 4, 12000);
        if (Math.round((resumed - clock) * 1000) !== 300 ||
            Math.round((stoppedAt - resumed) * 1000) !== 120) {
            throw new Error('audio clock suspension delayed the next tone after an idle period');
        }
        clock = 6;
        const [boundary] = await nextTone(latest + 6, 13700);
        if (Math.round((boundary - clock) * 1000) !== 1000) {
            throw new Error('a one-second lead must preserve the existing timeline');
        }
        const rewound = [
            { time: 15000, value: 910 },
            { time: 300, value: 520 },
            { time: 300, value: 790 },
            { time: 375, value: 0 },
        ];
        const restored = { instance: 'a', latest: latest + 10, cursor: latest + 10, items: rewound };
        (await nextQuery()).success({ result: { data: restored } });
        if (frequency.queue.join() !== '520,790' || gain.times.length !== 3 ||
            Math.round((gain.times[2] - gain.times[0]) * 1000) !== 75) {
            throw new Error('snapshot restore retained stale tones or dropped simultaneous events');
        }
        await nextTone(latest + 12, 20);
        if (frequency.queue.join() !== '680' || gain.times.length !== 2) {
            throw new Error('speaker clock rewind was missed across event pages');
        }
        const sync = async (seq, value) => {
            const items = [{ source: 'system', time: 10000 + seq, value }];
            const data = { instance: 'a', latest: seq, cursor: seq, items };
            (await nextQuery()).success({ result: { data } });
        };
        await sync(latest + 13, 0);
        if (gain.times.length || frequency.queue.length || gain.value !== 0) {
            throw new Error('system reset left the previous tone queued');
        }
        await sync(latest + 14, 525);
        if (frequency.queue.join() !== '525' || gain.queue.join() !== '0.06') {
            throw new Error('missing active tone after loading a snapshot');
        }
        await feed('b', latest + 14);
        if (gain.queue.length || frequency.queue.length || gain.value !== 0) {
            throw new Error('stale tone survived process replacement');
        }
        await feed('c', 20, 440);
        if (await feed('c', 21, 800) !== 20 || frequency.queue.join() !== '800') {
            throw new Error('restart replayed old tones or skipped the first new tone');
        }
        const late = await nextQuery();
        const hidden = Object.getOwnPropertyDescriptor(document, 'hidden');
        try {
            Object.defineProperty(document, 'hidden', { configurable: true, value: true });
            document.dispatchEvent(new Event('visibilitychange'));
        } finally {
            delete document.hidden;
            if (hidden) {
                Object.defineProperty(document, 'hidden', hidden);
            }
        }
        if (button.pressed || closed !== 1) {
            throw new Error('listener waited for a pending request while hidden');
        }
        button.toggle(true);
        await feed('c', 22);
        late.failure({ htmlStatus: 'old request' });
        if (!button.pressed || alerts.length) {
            throw new Error('a stale failure interrupted the new listener');
        }
        const stopped = 'VM 123 is not running\n';
        (await nextQuery()).failure({ htmlStatus: stopped + ' (500)', result: { message: stopped } });
        if (button.pressed || closed !== 2 || alerts.length) {
            throw new Error('shutdown did not stop the listener silently');
        }
        button.toggle(true);
        const error = 'QMP &lt;speaker&gt; &amp; filter';
        (await nextQuery()).failure({ htmlStatus: error });
        if (button.pressed || alerts.join() !== error) {
            throw new Error('lost the error for a failed event request');
        }
        button.toggle(true);
        await feed('d', 1);
        speakerRemoved = true;
        panel.fireEvent('show', panel);
        if (button.pressed || !button.hidden) {
            throw new Error('listener remained active after speaker removal');
        }
    } finally {
        button.toggle(false);
        window.AudioContext = Audio;
        Ext.Msg.alert = alert;
        Proxmox.Utils.API2Request = original;
    }
}

function testHardwareEvents(panel) {
    const original = Proxmox.Utils.API2Request;
    const history = panel.items.getAt(1);
    const events = history.getStore();
    const button = (label) => history.query('button').find((b) => b.text === gettext(label));
    const check = (ok, message) => {
        if (!ok) {
            throw new Error(message);
        }
    };
    const input = Array.from({ length: 350 }, (_, i) => ({
        seq: i + 1, device: 'rtc', kind: i < 100 ? 'cmos' : 'alarm', index: 96, value: i,
    }));
    let oldest = 1;
    let instance = 'first';
    try {
        Proxmox.Utils.API2Request = (options) => {
            const reply = (data) => options.success({ result: { data } });
            if (options.url.endsWith('/events')) {
                const { after, limit, kind } = options.params;
                const items = input.filter((e) => e.seq >= oldest && e.seq > after && (!kind || kind === e.kind))
                    .slice(0, limit);
                reply({
                    oldest, items, latest: input.length, cursor: items.length < limit ? input.length : items.at(-1).seq,
                    instance, lost: Math.max(0, oldest - after - 1),
                });
            } else if (options.url.endsWith('/hardware')) {
                reply({ running: 1, capabilities: { alarm: { type: 'rtc', device: 'rtc' } } });
            } else {
                return original(options);
            }
        };
        panel.setActiveTab(history);
        const kind = history.query('textfield')[1];
        kind.setValue('cmos');
        button('Filter').handler();
        check(events.getCount() === 100 && button('Next page').disabled, 'no empty filtered page');
        history.getSelectionModel().select(37);
        panel.fireEvent('show', panel);
        check(history.getSelection()[0]?.get('seq') === 38, 'retain selected event');
        input[37] = { ...input[37], value: 99 };
        panel.fireEvent('show', panel);
        check(!history.getSelection().length, 'do not select a reused sequence');
        kind.setValue('');
        button('Filter').handler();
        button('Next page').handler();
        check(events.first().get('seq') === 101, 'lookahead does not consume the next row');
        button('Next page').handler();
        oldest = 171;
        panel.fireEvent('show', panel);
        button('Previous page').handler();
        check(events.getCount() === 30 && events.last().get('seq') === 200, 'partial previous page');
        button('Next page').handler();
        check(events.first().get('seq') === 201, 'return to the same boundary');
        oldest = 211;
        panel.fireEvent('show', panel);
        check(events.first().get('seq') === 211 && button('Previous page').disabled, 'expire old pages');
        button('Next page').handler();
        oldest = 1;
        instance = 'second';
        panel.fireEvent('show', panel);
        check(events.first().get('seq') === 1 && button('Previous page').disabled, 'new process, same latest');
        history.getSelectionModel().select(1);
        instance = 'third';
        panel.fireEvent('show', panel);
        check(!history.getSelection().length, 'identical event in a new process');
        button('Next page').handler();
        instance = undefined;
        input.length = 100;
        panel.fireEvent('show', panel);
        check(events.getCount() === 100 && button('Previous page').disabled, 'old server, cursor equals latest');
    } finally {
        Proxmox.Utils.API2Request = original;
    }
}
