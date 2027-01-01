'use strict';

const { ClusterRender } = require('./cluster_render_client');
const { sources, decoder, detector, diagnostic, layer, mapRight, panel, panelRight, hudLayout, pixels } = require('./indicator');

const { debugLog } = require('./debug');
const { wireSettings } = require('./settings');

const frames = [0, 1, 2, 3].map(pixels);

function nowMs() {
    const t = process.hrtime();
    return t[0] * 1000 + t[1] / 1e6;
}

function start(ctx, renderer, clock) {
    const { ui, signals, settings, log, spec } = ctx;
    const trace = debugLog(ctx);
    if (ui) wireSettings(ctx, trace.snapshot);
    const cr = renderer || new ClusterRender(spec.id);
    const now = clock || nowMs;
    const brake = detector(), subs = [];
    let stopped = false, shown = null, layout = null, ref;
    let lastText, lastUi = -Infinity, lastTrace;
    let targetState = '-', layerState = '-', repaint = false;

    let lastLog = -Infinity, pending, framesSent;

    function requestedLayout() {
        if (settings.get('hud') === true) return hudLayout(cr.targets);
        if (settings.get('display') !== true) return null;
        const right = settings.get('right') === true;
        if (settings.get('panel') === true) return right ? panelRight : panel;
        return right ? mapRight : layer;
    }

    function rightPlacement() {
        return (!layout || layout.target !== 'hud') && settings.get('right') === true;
    }

    function state(event, atMs, reason) {
        return { event, atMs, reason, target: layout && layout.target, right: rightPlacement(),
            ready: cr.ready, preload: cr.preload, targetState, layerState };
    }

    function rendererEvent(event, reason) {
        if (!stopped && settings.get('debug')) trace.write(state(event, now(), reason));
    }

    // The client coalesces queued images while its socket is blocked.
    cr.on('frameSent', id => {
        if (id !== ref || !pending) return;
        const row = Object.assign({ event: 'frame', atMs: now() }, pending);
        pending = null;
        if (framesSent) framesSent.push(row);
        else if (settings.get('debug')) trace.write(row);
    });

    function sendFrame(value, decidedAtMs) {
        pending = decidedAtMs === null ? null : { decidedAtMs, value };
        return cr.pixels(ref, null, frames[value]);
    }

    function drop() {
        pending = null;
        if (ref) cr.drop(ref);
        ref = null;
        layerState = '-';
        shown = null;
    }

    function paint(next, decidedAtMs) {
        if (!ref) {
            const opts = Object.assign({}, layout);
            if (cr.preload) opts.preload = true;
            ref = cr.image(opts);
            // Start hidden with a blank backing image, including after reconnect.
            if (!ref || sendFrame(0, decidedAtMs) === false) return drop();
            shown = 0;
        }
        if (next === shown && !repaint) return;
        repaint = false;
        // Clear before yielding the slot so a fade cannot retain red pixels.
        if (sendFrame(next, decidedAtMs) === false) return drop();
        if (!!next !== !!shown) cr.set(ref, { visible: !!next });
        shown = next;
        return true;
    }

    function refresh(changed) {
        if (stopped) return;
        const time = now();
        const auto = settings.get('auto') === true;
        const result = brake.read(time, auto);
        const debug = settings.get('debug') === true;
        const decidedAtMs = debug ? now() : null;
        const requested = requestedLayout();
        if (requested !== layout) {
            const previous = layout;
            drop();
            layout = requested;
            targetState = '-';
            if (!layout) cr.close();
            else if (!previous) cr.connect();
        }
        framesSent = debug ? [] : null;
        const painted = layout && cr.ready && paint(result.value || 0, decidedAtMs);
        if (debug) {
            const key = [result.reason, result.value, auto, layout && layout.target, rightPlacement(), cr.ready, shown].join('/');
            if (changed || painted || framesSent.length || key !== lastTrace || time - lastLog >= 200) {
                trace.decision(state('decision', decidedAtMs), brake.samples, result, auto, shown);
                framesSent.forEach(trace.write);
                lastTrace = key;
                lastLog = time;
            }
            framesSent = null;
        } else lastTrace = pending = null;
        if (ui && time - lastUi >= 200) {
            const line = diagnostic(brake.samples, time, result);
            const status = !layout ? 'OFF' : !cr.ready ? '接続待ち' :
                layout.target + (cr.preload ? '+ ' : ' ') + targetState + '/' + layerState;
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
        rendererEvent('disconnected');
    });
    cr.on('target', (target, state, holder, reason) => {
        if (!layout || target !== layout.target) return;
        if (targetState !== state && state === 'shown') repaint = true;
        targetState = state;
        rendererEvent('target', reason);
    });
    cr.on('layer', (id, state, reason) => {
        if (!layout || id !== ref) return;
        if (layerState !== state && state === 'shown') repaint = true;
        layerState = state;
        rendererEvent('layer', reason);
    });
    cr.on('refused', (op, id, reason) => {
        rendererEvent('refused', reason);
        log.warn('renderer ' + op + ': ' + reason);
    });
    settings.onChange(refresh);

    sources.forEach((source, i) => {
        const { iface, field, member } = source;
        const name = iface + '.' + field + '.' + member;
        let decode = () => null;
        try {
            const config = signals.loadConfig(iface);
            decode = decoder(source, config);
            trace.schema(i, source, config);
        } catch (err) { log.warn(name + ': ' + err); }

        function receive(payload) {
            if (stopped) return;
            const time = now();
            let raw = payload && typeof payload === 'object' ? payload[member] : undefined;
            const xcc = member === 'activeFuncLongitudinal';
            if (xcc && raw && typeof raw === 'object') raw = raw.name === undefined ? raw.value : raw.name;
            const active = xcc && payload && payload.dispXCC ? payload.dispXCC.functionActive : undefined;
            const previous = brake.samples[i], value = decode(raw, active);
            brake.samples[i] = { time, value, raw, xcc, active };
            const acceleration = member === 'longitudinalAccelerationCentreOfGravity';
            refresh(!previous || (previous.value === null) !== (value === null) ||
                (!acceleration && (previous.raw !== raw || previous.active !== active)));
        }

        function onLost() {
            if (stopped) return;
            brake.samples[i] = null;
            refresh(true);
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
