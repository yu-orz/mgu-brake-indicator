'use strict';

const { ClusterRender } = require('./cluster_render_client');
const { sources, decoder, state, layer, pixels } = require('./indicator');

function nowMs() {
    const t = process.hrtime();
    return t[0] * 1000 + t[1] / 1e6;
}

function start({ signals, settings, log, spec }, renderer, clock) {
    const cr = renderer || new ClusterRender(spec.id);
    const now = clock || nowMs;
    const ref = cr.image(Object.assign({}, layer));
    const samples = [], subs = [], lastLog = [];
    let stopped = false, shown = null, connected = false;

    function refresh() {
        if (stopped) return;
        const enabled = settings.get('display') === true;
        if (enabled !== connected) {
            connected = enabled;
            if (enabled) cr.connect();
            else {
                cr.set(ref, { visible: false });
                cr.close();
                shown = null;
            }
        }
        if (!enabled || !cr.ready) return;
        const next = state(samples, now(), settings.get('levels') === true);
        if (next === shown) return;
        if (next !== null) cr.pixels(ref, null, pixels(next));
        if (shown === null || next === null) cr.set(ref, { visible: next !== null });
        shown = next;
    }

    cr.on('ready', refresh);
    cr.on('disconnected', () => {
        shown = null;
        cr.set(ref, { visible: false });
    });
    cr.on('refused', (op, id, reason) => log.warn('renderer ' + op + ': ' + reason));
    settings.onChange(refresh);

    sources.forEach((source, i) => {
        const { iface, field, member } = source;
        const name = iface + '.' + field + '.' + member;
        let decode = () => null;
        try { decode = decoder(source, signals.loadConfig(iface)); }
        catch (err) { log.warn(name + ': ' + err); }

        function receive(payload) {
            if (stopped) return;
            const raw = payload && typeof payload === 'object' ? payload[member] : undefined;
            const time = now(), value = decode(raw);
            samples[i] = { time, value };
            if (i === 0 && value !== true) samples[1] = null;
            if (settings.get('debug') === true && (lastLog[i] === undefined || time - lastLog[i] >= 200)) {
                const printable = typeof raw === 'number' || typeof raw === 'string' ? JSON.stringify(raw).slice(0, 80) : '?';
                log.info(name + ' raw=' + printable + ' decoded=' + value);
                lastLog[i] = time;
            }
        }

        function onLost() {
            samples[i] = null;
            if (i === 0) samples[1] = null;
            refresh();
        }
        signals.watch(iface, '1', { [field]: receive }, log, { onLost }).then(sub => {
            if (stopped) return sub.shutdown();
            subs[i] = sub;
            if (sub.error) log.warn(name + ': ' + sub.error);
        }).catch(err => log.warn(name + ': ' + err));
    });

    const timer = setInterval(refresh, 50);
    refresh();
    return { stop() {
        stopped = true;
        clearInterval(timer);
        cr.close();
        return Promise.all(subs.map(sub => sub.shutdown()));
    } };
}

module.exports = { start };
