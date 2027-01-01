'use strict';

const assert = require('assert');
const EventEmitter = require('events');
const { start } = require('../apps/yuorz_brake_indicator/controller');
const { sources, decoder, detector, layer, mapRight, panel, panelRight, hudLayout, pixels } = require('../apps/yuorz_brake_indicator/indicator');
const spec = require('../apps/yuorz_brake_indicator/app.json');

const configs = {};
// Synthetic enum numbers, intentionally unrelated to any particular car.
const members = [
    { n: 'dummy2', e: { BLS_MINUS_BETAETIGUNG: 42, KEINE_BLS_MINUS_BETAETIGUNG: 17 } },
    { n: 'statusBrakingDriver', t: 'UInt8', bw: 6 },
    { n: 'activeFuncLongitudinal', e: { XCC_AKTIV: 7, SLD_AKTIV: 3 } },
    { n: 'longitudinalAccelerationCentreOfGravity', t: 'UInt16' }
];
sources.forEach(({ iface, field }, i) => {
    configs[iface] = { fields: { [field]: { schema: { e: [members[i]] } } } };
    assert.strictEqual(spec.signals[iface][field], 's');
});
const [sw, level, xcc, ax] = sources.map(s => decoder(s, configs[s.iface]));
assert.strictEqual(sw(42), true);
assert.strictEqual(sw('KEINE_BLS_MINUS_BETAETIGUNG'), false);
for (const v of [1, true, undefined, null, '42']) assert.strictEqual(sw(v), null);
assert.deepStrictEqual([16, 17, 19, 23, 24, 25, 27, 31].map(level), [0, 1, 2, 3, 0, 1, 2, 3]);
for (const v of [18, 20, 15, 32, 63, '17', 17.5]) assert.strictEqual(level(v), null);
assert.throws(() => decoder(sources[1], { fields: {} }));
assert(spec.settings.every(s => s.default === (s.key === 'uploadUrl' ? '' : false)));
assert.strictEqual(spec.startType, 'manually');
assert.strictEqual(xcc(7, 1), true);
assert.strictEqual(xcc('XCC_AKTIV', false), false);
assert.strictEqual(xcc(3, true), false);
assert.strictEqual(xcc(1, true), null);
assert.strictEqual(xcc(7), null);
assert.strictEqual(ax(32500), 0);
assert.strictEqual(ax(32000), -1);
for (const raw of [0, 65535, '31000', NaN, 31000.5]) assert.strictEqual(ax(raw), null);
const brake = detector();
const put = (i, value, time) => { brake.samples[i] = { value, time }; };
assert.strictEqual(brake.read(0).value, null);
put(0, true, 0);
put(1, 3, 0);
assert.strictEqual(brake.read(0).value, 3);
put(1, 0, 120);
assert.strictEqual(brake.read(120).reason, '不一致');
put(1, 2, 121);
assert.strictEqual(brake.read(499).value, 2);
assert.strictEqual(brake.read(500).value, null);
put(2, true, 600);
put(3, ax(32000), 601);
assert.strictEqual(brake.read(601, false).value, null);
assert.strictEqual(brake.read(601, true).value, 1);
assert.strictEqual(brake.read(1100, true).value, null);
put(2, true, 1100);
assert.strictEqual(brake.read(1101, true).value, null);

const targets = 'map:1088x480,panel:1920x720,hud:800x480';
const largeHud = hudLayout(targets), smallHud = hudLayout('hud:480x240');
assert.strictEqual(hudLayout('hud:800x480'), largeHud);
assert.strictEqual(hudLayout(), smallHud);
assert.strictEqual(hudLayout('map:1088x480'), smallHud);
assert.deepStrictEqual([largeHud.x, largeHud.y], [376, 336]);
assert.deepStrictEqual([smallHud.x, smallHud.y], [216, 208]);
for (const hud of [largeHud, smallHud]) {
    assert.deepStrictEqual(hud, Object.assign({}, layer, {
        target: 'hud', z: 0, x: hud.x, y: hud.y, yield: true
    }));
    assert.strictEqual(hud.guide_hold, false);
    assert.strictEqual(hud.exclusive, false);
    assert.strictEqual(hud.contend, false);
}

// Real client capability negotiation and wire flags.
const { ClusterRender } = require('../apps/yuorz_brake_indicator/cluster_render_client');
const client = new ClusterRender(spec.id);
client._event({ ev: 'hello', preload: 1, targets });
assert(client.preload);
const id = client.image(Object.assign({}, layer, { preload: true }));
const msg = client._layerMsg(id, client.layers.get(id));
assert.strictEqual(msg.preload, 1);
assert.strictEqual(msg.guide_hold, 0);
assert(!('yield' in msg));
const panelId = client.image(panel);
assert(!('yield' in client._layerMsg(panelId, client.layers.get(panelId))));
const hudId = client.image(hudLayout(client.targets));
assert.strictEqual(client._layerMsg(hudId, client.layers.get(hudId)).yield, 1);
client._event({ ev: 'hello' });
assert(!client.preload);
let sentRef;
client.on('frameSent', ref => { sentRef = ref; });
client.sock = { write: () => true };
client.blocked = true;
client.pixels(id, null, pixels(2));
assert.strictEqual(sentRef, undefined);
client.blocked = false;
client._pump();
assert.strictEqual(sentRef, id);

assert.strictEqual(pixels(3).length, layer.w * layer.h * 4);
assert.strictEqual(pixels(3)[3], 0);

for (const value of [null, -1, 0, 4]) assert(pixels(value).every(byte => !byte));
for (const value of [1, 2, 3]) {
    const image = pixels(value);
    const color = x => image.readUInt32BE((8 * layer.w + x) * 4);
    assert.strictEqual(color(8), 0xff3838ff);
    for (let i = 0; i < 3; i++) assert.strictEqual(color(21 + 10 * i) === color(8), i < value);
}
for (const [rect, left, top, end, bottom] of [
    [largeHud, 352, 120, 680, 360], [smallHud, 0, 0, 480, 240],
    [hudLayout(), 120, 120, 680, 360], [hudLayout('hud:640x320'), 0, 0, 640, 320],
    [layer, 220, 380, 368, 448], [mapRight, 680, 374, 908, 448],
    [panel, 8, 643, 124, 709], [panelRight, 1816, 646, 1914, 712]
]) {
    assert(rect.x >= left && rect.y >= top && rect.x + rect.w <= end && rect.y + rect.h <= bottom);
    assert(!rect.visible && !rect.exclusive && !rect.contend);
}

const { createTrip } = require('../apps/yuorz_brake_indicator/trip');
const { tripLayout, tripPixels } = require('../apps/yuorz_brake_indicator/trip_render');
const trip = createTrip(1000, new Date(2027, 0, 1, 7, 8));
const midnight = { displayHour: 0, displayMinute: 1, displaySecond: 4 };
for (const patch of [{ displayHour: 24 }, { displayMinute: 60 }, { displaySecond: 60 },
    { statusDisplayClockTimeDate: 15 }, { displaySecond: '0' }, { displayDateYear: 0 },
    { displayDateYear: 2027, displayDateMonth: 2, displayDateDay: 29 }]) {
    trip.clock(Object.assign({}, midnight, patch), 1000);
}
assert.deepStrictEqual(trip.lines(60999), ['-- km', '07:08 +00:00']);
trip.clock(midnight, 126000);
trip.odometer({ mileageKilometre: 23817 }, 126000);
assert.deepStrictEqual(trip.lines(90061000), ['23817 km', '23:58 +25:01']);
trip.lost();
trip.clock({ displayHour: 9, displayMinute: 15 }, 90061000);
assert.deepStrictEqual(trip.lines(90061000), ['-- km', '23:58 +25:01']);
for (const v of [-1, 1.5, '42', 16777215, 0, 16777214]) {
    trip.odometer({ mileageKilometre: v }, 90061000);
    assert.strictEqual(trip.lines(90061000)[0], (v === 0 || v === 16777214 ? v : '--') + ' km');
}
assert.strictEqual(trip.lines(3600001000)[1], '23:58 +999h+');
for (const base of [layer, mapRight, panel, panelRight, largeHud, smallHud]) {
    const box = tripLayout(base);
    assert.strictEqual(tripLayout(base), box);
    assert(!box.visible && !box.exclusive && !box.contend && !box.guide_hold);
    assert.strictEqual(box.yield, base.yield);
    if (base === largeHud) assert(box.x > 352 && box.x + box.w <= 680 && box.y + box.h <= 360);
    if (base === smallHud) assert(box.x >= 120 && box.x + box.w <= 480 && box.y + box.h <= 240);
    for (const time of [3600000999, 3600001000]) {
        const buf = tripPixels(box, trip.lines(time));
        assert.strictEqual(buf.length, box.w * (box.h - layer.h) * 4);
        assert(buf.includes(Buffer.from([243, 248, 255, 255])));
        assert(buf.includes(Buffer.from([255, 207, 119, 255])));
        assert(!buf.includes(Buffer.from([255, 56, 56, 255])));
    }
}

// With a blocked socket the real client must retain the text and latest
// lamp in its single image cache, even if release comes before drain.
const box = tripLayout(largeHud);
const combinedId = client.image(box);
const lamp = [{ x: 48, y: 42, w: 48, h: 16 }];
const textPixels = tripPixels(box, ['23817 km', '09:15 +00:27']);
client.blocked = true;
client.pixels(combinedId, lamp, pixels(3));
client.pixels(combinedId, [{ x: 0, y: 0, w: 144, h: 42 }], textPixels);
client.pixels(combinedId, lamp, pixels(0));
client.blocked = false;
client._pump();
assert.strictEqual(sentRef, combinedId);
const cache = client.layers.get(combinedId).image;
assert.deepStrictEqual(cache.slice(0, textPixels.length), textPixels);
assert(cache.slice(textPixels.length).every(byte => !byte));

async function integration() {
    const listeners = {}, lost = {}, logs = [];
    let time = 0, shutdown = 0, refresh, visible = false, image;
    const flags = { display: false, right: false, debug: false };
    const cr = new EventEmitter();
    let drops = 0, layout, paints = 0, line, rects;
    cr.image = opts => { assert(!layout); layout = opts; return 1; };
    cr.drop = () => { assert(layout); drops++; visible = false; layout = null; };
    cr.set = (ref, opts) => {
        if (!opts.visible) assert.deepStrictEqual(image, pixels(0));
        visible = opts.visible;
    };
    cr.pixels = (ref, rect, data) => { rects = rect; image = data; paints++; cr.emit('frameSent', ref); };
    cr.connect = () => { cr.ready = true; cr.emit('ready'); };
    cr.close = () => { cr.ready = false; };
    const app = start({
        spec,
        ui: { text: (id, text) => { if (id === 'BRAKE_DIAG') line = text; }, onClick() {} },
        settings: { get: key => flags[key], onChange: fn => { refresh = fn; } },
        log: { fileLog: (level, s) => logs.push(JSON.parse(s)), warn: s => { throw Error(s); } },
        signals: {
            loadConfig: name => configs[name],
            watch: async (name, instance, handlers, log, opts) => {
                Object.assign(listeners, handlers);
                lost[name] = opts.onLost;
                return { shutdown: () => shutdown++ };
            }
        }
    }, cr, () => time);
    try {
        await Promise.resolve();
        const bls = dummy2 => listeners.InformationVehicleDrive({ dummy2 });
        const dsc = statusBrakingDriver => listeners.StabilizationManagement({ statusBrakingDriver });
        const tick = ms => { time += ms; refresh(); };
        bls(42);
        tick(200);
        assert(!visible && !cr.ready && !logs.length);
        assert(line.includes('BLS 42 / DSC -') && line.includes('未受信'));
        flags.display = true;
        refresh();
        assert.deepStrictEqual(layout, layer);
        assert(!visible && paints === 1);
        assert.deepStrictEqual(image, pixels(0));
        dsc(16);
        tick(200);
        assert(!visible && line.includes('不一致'));
        flags.debug = true;
        bls(42);
        dsc(19);
        assert(visible); // no tick or debounce
        assert.deepStrictEqual(image, pixels(2));
        const pedal = logs[logs.length - 2], sent = logs[logs.length - 1];
        assert.strictEqual(pedal.reason, '踏込');
        assert.strictEqual(pedal.signals.BLS.raw, 42);
        assert.strictEqual(pedal.signals.DSC.decoded, 2);
        assert(!pedal.signals.AX.received);
        assert(!pedal.signals.ODO.received && !pedal.signals.CLOCK.received);
        assert.strictEqual(sent.event, 'frame');
        assert.strictEqual(sent.decidedAtMs, pedal.atMs);
        assert(sent.atMs >= pedal.atMs && pedal.atMs >= pedal.signals.DSC.receivedAtMs);
        cr.emit('target', 'map', 'waiting', 'stock', 'yield');
        cr.emit('layer', 1, 'waiting', 'target');
        tick(200);
        assert(line.includes('42 / DSC 19') && line.includes('踏込') && line.includes('waiting/waiting'));
        assert(logs.some(s => s.event === 'target' && s.reason === 'yield'));
        const count = paints;
        cr.emit('target', 'map', 'shown');
        tick(10);
        assert.strictEqual(paints, count + 1);
        bls(17);
        assert(!visible);
        assert.deepStrictEqual(image, pixels(0));
        dsc(24);
        bls(42);
        dsc(23);
        assert.deepStrictEqual(image, pixels(3));
        tick(300);
        bls(42);
        dsc(23);
        tick(200);
        assert.strictEqual(paints, count + 3); // no 500 ms heartbeat
        tick(300);
        assert(!visible && line.includes('期限切れ'));
        assert.deepStrictEqual(image, pixels(0));
        assert.strictEqual(drops, 0);
        flags.right = true;
        refresh();
        assert.deepStrictEqual(layout, mapRight);
        flags.right = false;
        flags.panel = true;
        refresh();
        assert.deepStrictEqual(layout, panel);
        flags.right = true;
        refresh();
        assert.deepStrictEqual(layout, panelRight);
        bls(42);
        dsc(25);
        assert(visible);
        dsc(63);
        tick(200);
        assert(!visible && line.includes('63!') && line.includes('無効'));
        dsc(25);
        lost[sources[1].iface]();
        assert(!visible);
        dsc(25);
        assert(visible);
        lost[sources[0].iface]();
        assert(!visible);
        bls(42);
        assert(visible);
        cr.ready = false;
        cr.emit('disconnected');
        assert(!visible && !layout);
        cr.preload = true;
        cr.connect();
        assert(layout.preload && !visible);
        assert.deepStrictEqual(image, pixels(0));
        const same = layout, before = drops;
        const control = active => listeners.displayDriverAssistanceLongitudinal({
            activeFuncLongitudinal: { value: 7 }, dispXCC: { functionActive: active }
        });
        const accel = raw => listeners.statusLongitudinalAccelerationMassCenter({
            longitudinalAccelerationCentreOfGravity: raw
        });
        bls(17);
        dsc(16);
        control(true);
        accel(31900);
        assert(!visible);
        flags.auto = true;
        refresh();
        assert(visible);
        assert.deepStrictEqual(image, pixels(1));
        tick(200);
        assert(line.includes('XCC 7/1 / AX 31900') && line.includes('ACC減速推定'));
        const acc = logs.find(r => r.reason === 'ACC減速推定');
        assert(acc.preload && acc.right && acc.target === 'panel');
        assert(acc.signals.XCC.functionActive && acc.signals.XCC.decoded);
        assert.strictEqual(acc.signals.AX.raw, 31900);
        assert.strictEqual(acc.signals.AX.decoded, -1.2);
        control(false);
        assert(!visible);
        accel(32001);
        control(true);
        assert(!visible);
        accel(32000);
        assert(visible);
        bls(42);
        dsc(23);
        assert.deepStrictEqual(image, pixels(3));
        lost[sources[2].iface]();
        assert(visible);
        bls(17);
        assert(!visible);
        dsc(16);
        control(true);
        assert(visible);
        lost[sources[3].iface]();
        assert(!visible);
        accel(31900);
        tick(500);
        assert(!visible && layout === same && drops === before);
        assert.deepStrictEqual(image, pixels(0));
        flags.display = false;
        refresh();
        assert(!cr.ready && !layout);

        // HUD alone waits for hello, then uses the advertised glass size.
        cr.connect = () => {};
        flags.hud = true;
        refresh();
        assert(!layout);
        cr.targets = targets;
        cr.ready = true;
        cr.emit('ready');
        assert.deepStrictEqual(layout, Object.assign({}, largeHud, { preload: true }));
        const resident = layout;
        assert(!visible);
        bls(42);
        dsc(19);
        tick(200);
        assert(visible && line.includes('hud+'));
        assert.deepStrictEqual(image, pixels(2));
        flags.display = true;
        refresh();
        assert.strictEqual(layout, resident);
        bls(17);
        dsc(16);
        assert(!visible && layout === resident);
        assert.deepStrictEqual(image, pixels(0));
        flags.hud = false;
        refresh();
        assert.deepStrictEqual(layout, Object.assign({}, panelRight, { preload: true }));
        flags.hud = true;
        cr.targets = '';
        refresh();
        assert.strictEqual(layout.x, 216);
        cr.targets = targets;
        cr.emit('ready');
        assert.deepStrictEqual(layout, Object.assign({}, largeHud, { preload: true }));
        flags.display = false;
        refresh();
        assert(cr.ready && layout.target === 'hud');
        flags.hud = false;
        refresh();
        assert(!cr.ready && !layout);
        // First valid clock arrives while both targets are off.
        tick(125000 - time);
        listeners.statusShowTimeDate({ displayHour: 9, displayMinute: 17, displaySecond: 5, extra: 'secret' });
        listeners.statusRangeTankStatus({ mileageKilometre: 23817, extra: 'secret' });
        const sample = logs[logs.length - 1].signals;
        assert(sample.ODO.received && sample.CLOCK.received);
        assert.strictEqual(sample.ODO.raw, 23817);
        assert.strictEqual(sample.CLOCK.raw.displaySecond, 5);
        assert(!JSON.stringify(sample).includes('secret'));
        flags.trip = true;
        tick(27 * 60000 - time);
        assert(!layout);
        cr.connect = () => { cr.ready = true; cr.emit('ready'); };
        flags.display = flags.hud = true;
        refresh();
        const combined = layout;
        assert(visible && layout.preload && layout.yield && layout.target === 'hud');
        assert.deepStrictEqual(image, tripPixels(layout, ['23817 km', '09:15 +00:27']));
        const baseline = paints;
        tick(500);
        listeners.statusShowTimeDate(midnight);
        listeners.statusRangeTankStatus({ mileageKilometre: 23817 });
        assert.strictEqual(paints, baseline);
        bls(42);
        dsc(19);
        assert.deepStrictEqual(image, pixels(2));
        assert.deepStrictEqual(rects, [{ x: 48, y: 42, w: 48, h: 16 }]);
        listeners.statusRangeTankStatus({ mileageKilometre: 23818 });
        assert.deepStrictEqual(rects, [{ x: 0, y: 0, w: 144, h: 42 }]);
        assert.deepStrictEqual(image, tripPixels(layout, ['23818 km', '09:15 +00:27']));
        bls(17);
        assert.deepStrictEqual(image, pixels(0));
        assert(visible && layout === combined && paints === baseline + 3);
        tick(59500);
        assert.deepStrictEqual(image, tripPixels(layout, ['23818 km', '09:15 +00:28']));
        lost['de.bmw.infotainment.KombiIF']();
        assert.deepStrictEqual(image, tripPixels(layout, ['-- km', '09:15 +00:28']));
        flags.display = flags.hud = false;
        tick(60000);
        assert(!layout);
        flags.display = true;
        flags.panel = flags.right = false;
        refresh();
        assert(visible && layout.target === 'map' && !layout.exclusive && !layout.contend);
        assert.deepStrictEqual(image, tripPixels(layout, ['-- km', '09:15 +00:29']));
        flags.trip = false;
        refresh();
        assert(!visible && layout.w === 48);
    } finally { await app.stop(); }
    assert.strictEqual(shutdown, sources.length + 1);
}

async function uploadTests() {
    const fs = require('fs'), path = require('path');
    const { createLogger } = require('../vendor/mgu-kit/runtime/mgu');
    const { debugLog } = require('../apps/yuorz_brake_indicator/debug');
    const { wireSettings, endpoint, post } = require('../apps/yuorz_brake_indicator/settings');
    const dataDir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'brake-test-'));
    const file = path.join(dataDir, spec.id + '.log');
    const log = createLogger(spec.id, dataDir);
    const trace = debugLog({ spec, dataDir, log });
    sources.forEach((source, i) => trace.schema(i, source, configs[source.iface]));
    const https = require('https'), original = https.request;
    try {
        const click = {}, text = {}, prefs = {};
        const ui = {
            text: (id, v) => { text[id] = v; }, onClick: (id, fn) => { click[id] = fn; },
            open: id => assert.strictEqual(id, 'EDITOR'), close: id => assert.strictEqual(id, 'EDITOR')
        };
        const settings = { get: k => prefs[k], set: (k, v) => { prefs[k] = v; } };
        let calls = 0, status = 503;
        https.request = (opts, cb) => {
            calls++;
            assert.strictEqual(opts.method, 'POST');
            assert.strictEqual(opts.hostname, 'a.b');
            assert.strictEqual(opts.headers['Content-Type'], 'application/json');
            assert(opts.rejectUnauthorized);
            const req = new EventEmitter();
            req.end = body => {
                assert.strictEqual(body, trace.snapshot());
                assert.strictEqual(opts.headers['Content-Length'], Buffer.byteLength(body));
                cb({ statusCode: status, destroy() {} });
            };
            return req;
        };
        wireSettings({ ui, settings }, trace.snapshot, post);
        assert.strictEqual(trace.snapshot(), null);
        debugLog({ ui, log: { fileLog: () => false } }).write({ event: 'frame', atMs: 1 });
        assert(text.RESULT.includes('保存失敗'));
        for (const bad of ['http://a.b', 'https://key@a.b', 'https://a.b/?key=x', 'https://a.b:65536']) {
            assert(!endpoint(bad));
        }
        // Force two rotations using the kit's real writer in a disposable data directory.
        for (let i = 0; i < 2; i++) {
            log.info('secret'.repeat(44000));
            trace.write({ event: 'frame', atMs: i, decidedAtMs: i, value: 0 });
        }
        assert.deepStrictEqual(fs.readdirSync(dataDir).sort(), [spec.id + '.log', spec.id + '.log.1']);
        log.fileLog('BRAKE1', '{');
        log.fileLog('BRAKE1', JSON.stringify({ event: 'layer', atMs: 2, vin: 'secret', reason: 'secret' }));
        trace.decision({ event: 'decision', atMs: 3, target: 'hud' }, [
            { time: 1, raw: 'BLS_MINUS_BETAETIGUNG', value: true },
            { time: 2, raw: 19, value: 2 },
            { time: 2, raw: 'secret', active: { key: 'secret' }, value: null }
        ], { value: 2, reason: '踏込' }, false, 2, {
            ODO: { time: 2, raw: 'secret' },
            CLOCK: { time: 3, raw: { displayHour: 9, displayMinute: 'secret', extra: 'secret' } }
        });
        const body = trace.snapshot(), payload = JSON.parse(body);
        assert(!body.includes('secret') && !body.includes('vin'));
        assert.strictEqual(payload.version, spec.version);
        assert.deepStrictEqual(payload.records.map(r => r.atMs), [0, 1, 2, 3]);
        assert.strictEqual(payload.records[3].target, 'hud');
        assert.deepStrictEqual(payload.records[3].signals.CLOCK.raw, { displayHour: 9, displayMinute: null });
        assert.strictEqual(payload.records[3].signals.ODO.raw, null);
        assert.strictEqual(payload.records[3].signals.BLS.raw, 'BLS_MINUS_BETAETIGUNG');
        assert.strictEqual(payload.records[3].signals.XCC.raw, null);
        await click.BTN_SEND();
        assert(text.RESULT.includes(spec.id + '.log') && text.RESULT.includes('サーバーとペアリング') && text.RESULT.includes('停車中のみ'));
        prefs.uploadUrl = 'http://a.b';
        await click.BTN_SEND();
        assert(text.RESULT.includes('HTTPS') && !calls);
        click.BTN_URL();
        click.CHAR_0();
        click.NEXT_GROUP();
        click.NEXT_GROUP();
        click.CHAR_6();
        for (let i = 0; i < 5; i++) click.NEXT_GROUP();
        click.CHAR_1();
        click.SAVE_URL();
        assert.strictEqual(prefs.uploadUrl, 'https://a.b');
        assert.strictEqual(text.DESTINATION, '設定済み（a.b）');
        await Promise.all([click.BTN_SEND(), click.BTN_SEND()]);
        assert.strictEqual(calls, 1);
        assert(text.RESULT.includes('失敗'));
        assert.strictEqual(trace.snapshot(), body);
        status = 204;
        await click.BTN_SEND();
        assert.strictEqual(calls, 2);
        assert.strictEqual(text.RESULT, '送信完了');
        assert.strictEqual(trace.snapshot(), body);
    } finally {
        https.request = original;
        for (const name of fs.readdirSync(dataDir)) fs.unlinkSync(path.join(dataDir, name));
        fs.rmdirSync(dataDir);
    }
}

async function pairingTests() {
    const { wireSettings } = require('../apps/yuorz_brake_indicator/settings');
    const host = 'https://mgu-debug.p-yamasoft.jp';
    const ingest = host + '/ingest/brake/DUMMY_TEST_TOKEN';
    const start = { ok: true, pairing_id: 'dummy-id', code: '012345', expires_in: 15 };
    const pending = { ok: true, status: 'pending' };
    const approved = { ok: true, status: 'approved', ingest_url: ingest };
    const click = {}, text = {}, writes = [], calls = [], waits = [];
    let time = 0, replies = [], sends = 0;
    const ui = {
        text: (id, value) => { text[id] = value; },
        onClick: (id, fn) => { click[id] = fn; },
        open() {}
    };
    const settings = {
        get: () => writes.length ? writes[writes.length - 1][1] : 'https://example.org/manual/path',
        set: (key, value, source) => writes.push([key, value, source])
    };
    wireSettings({ ui, settings }, () => '{}', async () => { sends++; }, {
        now: () => time,
        delay: async ms => { waits.push(ms); time += ms; },
        postJson: async (url, body) => {
            calls.push([url.href, JSON.parse(body), text.RESULT]);
            const reply = replies.shift();
            if (reply instanceof Error) throw reply;
            return reply;
        }
    });
    assert.strictEqual(text.DESTINATION, '設定済み（example.org）');
    for (const bad of [null, new Error('network'), Object.assign({}, start, { code: '12345' }),
        Object.assign({}, start, { code: 123456 }), Object.assign({}, start, { pairing_id: 'x'.repeat(129) })]) {
        replies = [bad];
        await click.BTN_PAIR();
        assert(text.RESULT.includes('ペアリング失敗') && text.RESULT.includes('もう一度'));
    }
    assert.strictEqual(waits.length, 0);
    for (const reply of [null, { ok: true, status: 'expired' }, { ok: false, status: 'pending' }]) {
        replies = [start, reply];
        await click.BTN_PAIR();
        assert(text.RESULT.includes('期限切れ'));
        assert.strictEqual(replies.length, 0);
    }
    for (const url of ['https://example.org/ingest/brake/DUMMY_TEST_TOKEN', host + '/ingest/other/DUMMY_TEST_TOKEN',
        host + '/ingest/brake/../other', host + '/ingest/brake/DUMMY_TEST_TOKEN?x']) {
        replies = [start, Object.assign({}, approved, { ingest_url: url })];
        await click.BTN_PAIR();
        assert(text.RESULT.includes('失敗'));
    }
    time = 0;
    replies = [Object.assign({}, start, { expires_in: 7 }), new Error('network'), pending, approved];
    await click.BTN_PAIR();
    assert.strictEqual(time, 7000);
    assert(text.RESULT.includes('期限切れ'));
    for (const seconds of [0, 600, 'invalid', undefined]) {
        time = 0;
        replies = [Object.assign({}, start, { expires_in: seconds })].concat(Array(100).fill(pending));
        await click.BTN_PAIR();
        assert.strictEqual(time, seconds === 0 ? 1000 : 300000);
        assert(text.RESULT.includes('期限切れ'));
    }
    assert.strictEqual(writes.length, 0);
    assert.strictEqual(text.DESTINATION, '設定済み（example.org）');

    waits.length = calls.length = 0;
    replies = [start, pending, new Error('network'), approved];
    await Promise.all([click.BTN_PAIR(), click.BTN_PAIR(), click.BTN_SEND()]);
    assert.strictEqual(sends, 0);
    const prompt = 'スマホで mgu-debug.p-yamasoft.jp/pair を開き、コード 012345 を入力してください';
    const poll = [host + '/pair/poll', { pairing_id: 'dummy-id' }, prompt];
    assert.deepStrictEqual(calls, [[host + '/pair/start', { app: 'brake' }, 'ペアリング開始中…'], poll, poll, poll]);
    assert.deepStrictEqual(waits, [3000, 3000, 3000]);
    assert.deepStrictEqual(writes, [['uploadUrl', ingest, 'user']]);
    assert.strictEqual(text.RESULT, 'ペアリング完了');
    assert.strictEqual(text.DESTINATION, '設定済み（mgu-debug.p-yamasoft.jp）');
    click.BTN_URL();
    assert.strictEqual(text.DRAFT, 'https://');
}

async function postJsonTests() {
    const { postJson, endpoint } = require('../apps/yuorz_brake_indicator/settings');
    const https = require('https'), original = https.request, originalTimer = global.setTimeout;
    const url = endpoint('https://mgu-debug.p-yamasoft.jp/pair/start');
    const body = JSON.stringify({ app: 'brake' });
    let status = 200, chunks = ['{"ok":', 'true}'], timeout, destroyed;
    try {
        global.setTimeout = (fn, ms) => {
            timeout = ms;
            return originalTimer(fn, ms);
        };
        https.request = (opts, cb) => {
            assert.strictEqual(opts.hostname, url.hostname);
            assert.strictEqual(opts.path, url.pathname);
            assert.strictEqual(opts.method, 'POST');
            assert.strictEqual(opts.rejectUnauthorized, true);
            assert.strictEqual(opts.headers['Content-Type'], 'application/json');
            assert.strictEqual(opts.headers['Content-Length'], Buffer.byteLength(body));
            const req = new EventEmitter();
            req.end = value => {
                assert.strictEqual(value, body);
                const res = new EventEmitter();
                res.statusCode = status;
                res.destroy = () => { destroyed = true; };
                destroyed = false;
                cb(res);
                for (const chunk of chunks) if (!destroyed) res.emit('data', Buffer.from(chunk));
                if (!destroyed) res.emit('end');
            };
            return req;
        };
        assert.deepStrictEqual(await postJson(url, body), { ok: true });
        assert.strictEqual(timeout, 10000);
        status = 403;
        assert.strictEqual(await postJson(url, body), null);
        status = 200;
        chunks = ['{'];
        assert.strictEqual(await postJson(url, body), null);
        chunks = [' '.repeat(16384), '{}'];
        assert.strictEqual(await postJson(url, body), null);
        assert(destroyed);
    } finally {
        https.request = original;
        global.setTimeout = originalTimer;
    }
}

integration().then(uploadTests).then(pairingTests).then(postJsonTests)
    .then(() => console.log('OK')).catch(e => { console.error(e); process.exitCode = 1; });
