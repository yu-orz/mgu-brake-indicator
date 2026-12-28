'use strict';

const { ClusterRender } = require('./cluster_render_client');
const { sources, decoder, detector, diagnostic, layer, mapRight, panel, panelRight, pixels } = require('./indicator');

function nowMs() {
    const t = process.hrtime();
    return t[0] * 1000 + t[1] / 1e6;
}

function start({ ui, signals, settings, log, spec }, renderer, clock) {
    const cr = renderer || new ClusterRender(spec.id);
    const now = clock || nowMs;
    const brake = detector(), subs = [], lastLog = [];
    let stopped = false, shown = null, layout = null, ref;
    let lastText, lastUi = -Infinity, lastPaint = -Infinity, lastTrace;
    let targetState = '-', layerState = '-', repaint = false;

    function hide() {
        // Drop immediately so the renderer cannot fade or replay a stale lamp.
        if (ref) cr.drop(ref);
        ref = null;
        layerState = '-';
        shown = null;
    }

    function refresh() {
        if (stopped) return;
        const time = now();
        const result = brake.read(time);
        const right = settings.get('right') === true;
        const position = settings.get('panel') === true ?
            (right ? panelRight : panel) : (right ? mapRight : layer);
        const requested = settings.get('display') === true ? position : null;
        if (requested !== layout) {
            const previous = layout;
            hide();
            layout = requested;
            targetState = '-';
            if (!layout) cr.close();
            else if (!previous) cr.connect();
        }
        if (layout && cr.ready) {
            const next = result.value;
            if (!(next > 0)) hide();
            else if (next !== shown || repaint || time - lastPaint >= 500) {
                if (!ref) ref = cr.image(Object.assign({}, layout));
                repaint = false;
                lastPaint = time;
                if (!ref || cr.pixels(ref, null, pixels(next)) === false) hide();
                else {
                    if (shown === null) cr.set(ref, { visible: true });
                    shown = next;
                }
            }
        }
        const line = diagnostic(brake.samples, time, result);
        const status = !layout ? 'OFF' : !cr.ready ? '接続待ち' :
            layout.target + ' ' + targetState + '/' + layerState;
        if (settings.get('debug') === true) {
            const trace = line + ' request=' + shown + ' renderer=' + status;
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
        hide();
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
            const raw = payload && typeof payload === 'object' ? payload[member] : undefined;
            const time = now(), value = decode(raw);
            const result = brake.update(i, { time, value, raw }, time);
            if (!(result.value > 0)) hide();
            if (settings.get('debug') === true && (lastLog[i] === undefined || time - lastLog[i] >= 200)) {
                const printable = typeof raw === 'number' || typeof raw === 'string' ? JSON.stringify(raw).slice(0, 80) : '?';
                log.info(name + ' raw=' + printable + ' decoded=' + value);
                lastLog[i] = time;
            }
        }

        function onLost() {
            if (stopped) return;
            brake.update(i, null, now());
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
        hide();
        cr.close();
        return Promise.all(subs.map(sub => sub.shutdown()));
    } };
}

module.exports = { start };
