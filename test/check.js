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
    { n: 'statusBrakingDriver', t: 'UInt8', bw: 6 }
];
sources.forEach(({ iface, field }, i) => {
    configs[iface] = { fields: { [field]: { schema: { e: [members[i]] } } } };
    assert.strictEqual(spec.signals[iface][field], 's');
});
const [sw, level] = sources.map(s => decoder(s, configs[s.iface]));
assert.strictEqual(sw(42), true);
assert.strictEqual(sw('KEINE_BLS_MINUS_BETAETIGUNG'), false);
for (const v of [1, true, undefined, null, '42']) assert.strictEqual(sw(v), null);
assert.deepStrictEqual([16, 17, 19, 23, 24, 25, 27, 31].map(level), [0, 1, 2, 3, 0, 1, 2, 3]);
for (const v of [18, 20, 15, 32, 63, '17', 17.5]) assert.strictEqual(level(v), null);
assert.throws(() => decoder(sources[1], { fields: {} }));
assert(spec.settings.every(s => s.default === false));
assert.strictEqual(spec.startType, 'manually');
const brake = detector();
const put = (i, value, time) => brake.update(i, { value, time }, time);
assert.strictEqual(brake.read(0).value, null);
put(0, true, 0);
put(1, 3, 0);
assert.strictEqual(brake.read(99).value, null);
assert.strictEqual(brake.read(100).value, 3);
assert.strictEqual(put(1, 1, 110).value, 1);
assert.strictEqual(put(1, 0, 120).value, null);
put(1, 2, 121);
assert.strictEqual(brake.read(220).value, null);
assert.strictEqual(brake.read(221).value, 2);
put(1, 2, 490);
assert.strictEqual(brake.read(499).value, 2);
assert.strictEqual(brake.read(500).value, null);
put(0, true, 501);
assert.strictEqual(brake.read(601).value, 2);
assert.strictEqual(put(1, 2, 990).value, null); // stale gap between ticks
assert.strictEqual(put(0, false, 991).reason, '不一致');
assert.strictEqual(put(1, null, 992).value, null);
assert.strictEqual(pixels(3).length, layer.w * layer.h * 4);
assert.strictEqual(pixels(3)[3], 0);

for (const value of [null, -1, 0, 4]) assert(pixels(value).every(byte => !byte));
for (const value of [1, 2, 3]) {
    const image = pixels(value);
    const color = x => image.readUInt32BE((8 * layer.w + x) * 4);
    assert.strictEqual(color(8), 0xff3838ff);
    for (let i = 0; i < 3; i++) assert.strictEqual(color(24 + 16 * i) === color(8), i < value);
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
    let layout, paints = 0, line;
    cr.image = opts => { assert(!layout); layout = opts; return 1; };
    cr.drop = () => { assert(layout); visible = false; layout = null; };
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
        assert(!layout && !paints);
        assert(!visible);
        dsc(16); // BLS alone, e.g. automated braking
        tick(200);
        assert(!visible && line.includes('不一致'));
        flags.debug = true;
        bls(42);
        dsc(19);
        tick(99);
        assert(!visible);
        tick(1);
        assert(visible);
        assert.deepStrictEqual(layout, layer);
        assert.deepStrictEqual(image, pixels(2));
        cr.emit('target', 'map', 'waiting', 'stock', 'yield');
        cr.emit('layer', 1, 'waiting', 'target');
        tick(100);
        assert(line.includes('42 / DSC 19') && line.includes('踏込') && line.includes('waiting/waiting'));
        assert(logs.some(s => s.includes('reason=yield')));
        assert.deepStrictEqual(image, pixels(2));
        const count = paints;
        cr.emit('target', 'map', 'shown');
        tick(10);
        assert.strictEqual(paints, count + 1);
        flags.right = true;
        dsc(23);
        refresh();
        assert.deepStrictEqual(layout, mapRight);
        assert.deepStrictEqual(image, pixels(3));
        const pressedPaints = paints;
        bls(17);
        assert(!visible);
        tick(100);
        assert(!visible);
        dsc(24);
        tick(100);
        assert(!visible && !layout);
        assert.strictEqual(paints, pressedPaints);
        flags.right = false;
        dsc(63);
        assert(!visible);
        tick(200);
        assert(line.includes('63!') && line.includes('無効'));
        flags.panel = true;
        bls(42);
        dsc(25);
        tick(100);
        assert.deepStrictEqual(layout, panel);
        assert(!layout.contend && !layout.exclusive && visible);
        assert.deepStrictEqual(image, pixels(1));
        flags.right = true;
        refresh();
        assert.deepStrictEqual(layout, panelRight);
        dsc(63);
        assert(!visible && !layout);
        dsc(25);
        tick(100);
        assert(visible);
        cr.ready = false;
        cr.emit('disconnected');
        assert(!visible);
        cr.connect();
        assert(visible);
        const before = paints;
        tick(200);
        bls(42);
        dsc(25);
        tick(300);
        assert.strictEqual(paints, before + 1);
        lost[sources[1].iface]();
        assert(!visible);
        dsc(25);
        tick(100);
        assert(visible);
        lost[sources[0].iface]();
        assert(!visible);
        bls(42);
        tick(100);
        assert(visible);
        tick(300);
        assert(!visible && line.includes('期限切れ'));
        flags.display = false;
        refresh();
        assert(!cr.ready && !layout);
    } finally { await app.stop(); }
    assert.strictEqual(shutdown, 2);
}

integration().then(() => console.log('OK')).catch(e => { console.error(e); process.exitCode = 1; });
