'use strict';

const { ClusterRender } = require('./cluster_render_client');
const { sources, decoder, detector, diagnostic, layer, mapRight, panel, panelRight, pixels } = require('./indicator');

const frames = [0, 1, 2, 3].map(pixels);

function nowMs() {
    const t = process.hrtime();
    return t[0] * 1000 + t[1] / 1e6;
}

function start({ ui, signals, settings, log, spec }, renderer, clock) {
    const cr = renderer || new ClusterRender(spec.id);
    const now = clock || nowMs;
    const brake = detector(), subs = [], lastLog = [];
    let stopped = false, shown = null, layout = null, ref;
    let lastText, lastUi = -Infinity, lastTrace;
    let targetState = '-', layerState = '-', repaint = false;

    function drop() {
        if (ref) cr.drop(ref);
        ref = null;
        layerState = '-';
        shown = null;
    }

    function paint(next) {
        if (!ref) {
            const opts = Object.assign({}, layout);
            if (cr.preload) opts.preload = true;
            ref = cr.image(opts);
            // Start hidden with a blank backing image, including after reconnect.
            if (!ref || cr.pixels(ref, null, frames[0]) === false) return drop();
            shown = 0;
        }
        if (next === shown && !repaint) return;
        repaint = false;
        // Clear before yielding the slot so a fade cannot retain red pixels.
        if (cr.pixels(ref, null, frames[next]) === false) return drop();
        if (!!next !== !!shown) cr.set(ref, { visible: !!next });
        shown = next;
    }

    function refresh() {
        if (stopped) return;
        const time = now();
        const result = brake.read(time, settings.get('auto') === true);
        const right = settings.get('right') === true;
        const position = settings.get('panel') === true ?
            (right ? panelRight : panel) : (right ? mapRight : layer);
        const requested = settings.get('display') === true ? position : null;
        if (requested !== layout) {
            const previous = layout;
            drop();
            layout = requested;
            targetState = '-';
            if (!layout) cr.close();
            else if (!previous) cr.connect();
        }
        if (layout && cr.ready) paint(result.value || 0);
        const debug = settings.get('debug') === true;
        if (!debug && (!ui || time - lastUi < 200)) return;
        const line = diagnostic(brake.samples, time, result);
        const status = !layout ? 'OFF' : !cr.ready ? '接続待ち' :
            layout.target + (cr.preload ? '+ ' : ' ') + targetState + '/' + layerState;
        if (debug) {
            const trace = result.reason + ' request=' + shown + ' renderer=' + status;
            if (lastTrace !== trace) log.info(trace);
            lastTrace = trace;
        } else lastTrace = null;
        if (ui && time - lastUi >= 200) {
            const message = line + '  ' + status;
            if (message !== lastText) {
                lastUi = time;
                lastText = message;
                ui.text('BRAKE_DIAG', message);
            }
        }
    }

    cr.on('ready', refresh);
    cr.on('disconnected', () => {
        // Client replays its image cache BEFORE ready. Evict it on disconnect.
        brake.samples.fill(null);
        drop();
        targetState = layerState = '-';
    });
    cr.on('target', (target, state, holder, reason) => {
        if (!layout || target !== layout.target) return;
        if (targetState !== state && state === 'shown') repaint = true;
        targetState = state;
        if (settings.get('debug')) log.info(target + ' ' + state + ' holder=' + holder + ' reason=' + reason);
    });
    cr.on('layer', (id, state, reason) => {
        if (!layout || id !== ref) return;
        if (layerState !== state && state === 'shown') repaint = true;
        layerState = state;
        if (settings.get('debug')) log.info('layer ' + state + ' reason=' + reason);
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
            let raw = payload && typeof payload === 'object' ? payload[member] : undefined;
            const xcc = member === 'activeFuncLongitudinal';
            if (xcc && raw && typeof raw === 'object') raw = raw.name === undefined ? raw.value : raw.name;
            const active = xcc && payload && payload.dispXCC ? payload.dispXCC.functionActive : undefined;
            const time = now(), value = decode(raw, active);
            brake.samples[i] = { time, value, raw, xcc, active };
            refresh();
            if (settings.get('debug') === true && (lastLog[i] === undefined || time - lastLog[i] >= 200)) {
                const printable = typeof raw === 'number' || typeof raw === 'string' ? JSON.stringify(raw).slice(0, 80) : '?';
                log.info(name + ' raw=' + printable + (xcc ? ' functionActive=' + active : '') + ' decoded=' + value);
                lastLog[i] = time;
            }
        }

        function onLost() {
            if (stopped) return;
            brake.samples[i] = null;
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
        drop();
        cr.close();
        return Promise.all(subs.map(sub => sub.shutdown()));
    } };
}

module.exports = { start };
