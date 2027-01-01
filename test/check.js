'use strict';

const assert = require('assert');
const EventEmitter = require('events');
const { start } = require('../apps/yuorz_brake_indicator/controller');
const { sources, decoder, detector, layer, mapRight, panel, panelRight, pixels } = require('../apps/yuorz_brake_indicator/indicator');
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
assert(spec.settings.every(s => s.default === false));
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

// Real client capability negotiation and wire flags.
const { ClusterRender } = require('../apps/yuorz_brake_indicator/cluster_render_client');
const client = new ClusterRender(spec.id);
client._event({ ev: 'hello', preload: 1 });
assert(client.preload);
const id = client.image(Object.assign({}, layer, { preload: true }));
const msg = client._layerMsg(id, client.layers.get(id));
assert.strictEqual(msg.preload, 1);
assert.strictEqual(msg.guide_hold, 0);
client._event({ ev: 'hello' });
assert(!client.preload);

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
    [layer, 220, 380, 368, 448], [mapRight, 680, 374, 908, 448],
    [panel, 8, 643, 124, 709], [panelRight, 1816, 646, 1914, 712]
]) {
    assert(rect.x >= left && rect.y >= top && rect.x + rect.w <= end && rect.y + rect.h <= bottom);
    assert(!rect.visible && !rect.exclusive && !rect.contend);
}

async function integration() {
    const listeners = {}, lost = {}, logs = [];
    let time = 0, shutdown = 0, refresh, visible = false, image;
    const flags = { display: false, right: false, debug: false };
    const cr = new EventEmitter();
    let drops = 0, layout, paints = 0, line;
    cr.image = opts => { assert(!layout); layout = opts; return 1; };
    cr.drop = () => { assert(layout); drops++; visible = false; layout = null; };
    cr.set = (ref, opts) => { visible = opts.visible; };
    cr.pixels = (ref, rect, data) => { image = data; paints++; };
    cr.connect = () => { cr.ready = true; cr.emit('ready'); };
    cr.close = () => { cr.ready = false; };
    const app = start({
        spec,
        ui: { text: (id, text) => { assert.strictEqual(id, 'BRAKE_DIAG'); line = text; } },
        settings: { get: key => flags[key], onChange: fn => { refresh = fn; } },
        log: { info: s => logs.push(s), warn: s => { throw Error(s); } },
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
        cr.emit('target', 'map', 'waiting', 'stock', 'yield');
        cr.emit('layer', 1, 'waiting', 'target');
        tick(200);
        assert(line.includes('42 / DSC 19') && line.includes('踏込') && line.includes('waiting/waiting'));
        assert(logs.some(s => s.includes('reason=yield')));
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
    } finally { await app.stop(); }
    assert.strictEqual(shutdown, sources.length);
}

integration().then(() => console.log('OK')).catch(e => { console.error(e); process.exitCode = 1; });
