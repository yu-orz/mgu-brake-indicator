'use strict';

const { ClusterRender } = require('./cluster_render_client');
const { sources, decoder, detector, diagnostic, layer, mapRight, panel, panelRight, hudLayout, pixels } = require('./indicator');

const { createTrip } = require('./trip');
const { tripLayout, tripPixels } = require('./trip_render');
const { debugLog } = require('./debug');
const { wireSettings } = require('./settings');

const frames = [0, 1, 2, 3].map(pixels);

function nowMs() {
    const t = process.hrtime();
    return t[0] * 1000 + t[1] / 1e6;
}

function start(ctx, renderer, clock) {
    const now = clock || nowMs;
    const trip = createTrip(now());
    const { ui, signals, settings, log, spec } = ctx;
    const trace = debugLog(ctx);
    if (ui) wireSettings(ctx, trace.snapshot);
    const cr = renderer || new ClusterRender(spec.id);
    const brake = detector(), subs = [];
    let stopped = false, shown = null, layout = null, ref;
    let lampRect, textRect, lastLines;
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
        return cr.pixels(ref, lampRect, frames[value]);
    }

    function drop() {
        pending = null;
        if (ref) cr.drop(ref);
        ref = null;
        layerState = '-';
        shown = lastLines = lampRect = textRect = null;
    }

    function paint(next, decidedAtMs, time) {
        if (!ref) {
            const opts = Object.assign({}, layout);
            if (cr.preload) opts.preload = true;
            ref = cr.image(opts);
            if (layout.w !== layer.w) {
                const y = layout.h - layer.h;
                lampRect = [{ x: (layout.w - layer.w) / 2, y, w: layer.w, h: layer.h }];
                textRect = [{ x: 0, y: 0, w: layout.w, h: y }];
            }
            // Start hidden with a blank backing image, including after reconnect.
            if (!ref || sendFrame(0, decidedAtMs) === false) return drop();
            shown = 0;
        }
        // Always submit the original lamp pixels first, including transparent release.
        const changed = next !== shown || repaint;
        if (changed && sendFrame(next, decidedAtMs) === false) return drop();
        const wasVisible = !!shown || !!lastLines;
        shown = next;
        let textChanged = false;
        if (textRect) {
            const lines = trip.lines(time);
            textChanged = repaint || !lastLines || lines[0] !== lastLines[0] || lines[1] !== lastLines[1];
            if (textChanged) {
                // Keep any pending lamp timestamp if the socket coalesces both rectangles.
                if (!pending && decidedAtMs !== null) pending = { decidedAtMs, value: next };
                if (cr.pixels(ref, textRect, tripPixels(layout, lines)) === false) return drop();
                lastLines = lines;
            }
        }
        repaint = false;
        const visible = !!next || !!lastLines;
        if (visible !== wasVisible) cr.set(ref, { visible });
        return changed || textChanged;
    }

    function refresh(changed) {
        if (stopped) return;
        const time = now();
        const auto = settings.get('auto') === true;
        const result = brake.read(time, auto);
        const debug = settings.get('debug') === true;
        const decidedAtMs = debug ? now() : null;
        const base = requestedLayout();
        const requested = base && settings.get('trip') === true ? tripLayout(base) : base;
        if (requested !== layout) {
            const previous = layout;
            drop();
            layout = requested;
            targetState = '-';
            if (!layout) cr.close();
            else if (!previous) cr.connect();
        }
        framesSent = debug ? [] : null;
        const painted = layout && cr.ready && paint(result.value || 0, decidedAtMs, time);
        if (debug) {
            const key = [result.reason, result.value, auto, layout && layout.target, rightPlacement(), cr.ready, shown].join('/');
            if (changed || painted || framesSent.length || key !== lastTrace || time - lastLog >= 200) {
                trace.decision(state('decision', decidedAtMs), brake.samples, result, auto, shown, trip.samples);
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

    function subscribe(iface, handlers, onLost) {
        signals.watch(iface, '1', handlers, log, { onLost }).then(sub => {
            if (stopped) return sub.shutdown();
            subs.push(sub);
            if (sub.error) log.warn(iface + ': ' + sub.error);
        }).catch(err => log.warn(iface + ': ' + err));
    }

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
        subscribe(iface, { [field]: receive }, onLost);
    });

    function receiveTrip(update) {
        return payload => {
            if (stopped) return;
            update(payload, now());
            refresh(true);
        };
    }
    subscribe('de.bmw.infotainment.KombiIF', {
        statusRangeTankStatus: receiveTrip(trip.odometer),
        statusShowTimeDate: receiveTrip(trip.clock)
    }, receiveTrip(trip.lost));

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
