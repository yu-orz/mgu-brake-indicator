'use strict';

const assert = require('assert');
const EventEmitter = require('events');
const { start } = require('../apps/yuorz_brake_indicator/controller');
const { sources, decoder, state, layer, pixels } = require('../apps/yuorz_brake_indicator/indicator');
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
const samples = [{ value: true, time: 0 }, { value: 3, time: 0 }];
assert.strictEqual(state(samples, 499, true), 3);
assert.strictEqual(state(samples, 500, true), -1);
assert.strictEqual(state(samples, 1000, true), null);
assert.strictEqual(state([], 0, true), null);
assert.strictEqual(pixels(3).length, layer.w * layer.h * 4);
assert.strictEqual(pixels(3)[3], 0);

async function integration() {
    const listeners = {}, lost = {}, logs = [];
    let time = 0, shutdown = 0, refresh, visible = false, image;
    const flags = { display: false, levels: false, debug: false };
    const cr = new EventEmitter();
    cr.image = opts => { assert.strictEqual(opts.target, 'map'); return 1; };
    cr.set = (ref, opts) => { visible = opts.visible; };
    cr.pixels = (ref, rect, data) => { image = data; };
    cr.connect = () => { cr.ready = true; cr.emit('ready'); };
    cr.close = () => { cr.ready = false; };
    const app = start({
        spec,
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
        listeners.InformationVehicleDrive({ dummy2: 42 });
        refresh();
        assert(!visible && !cr.ready && !logs.length);
        flags.display = true;
        refresh();
        assert(visible);
        assert.deepStrictEqual(image, pixels(-1));
        flags.debug = flags.levels = true;
        listeners.StabilizationManagement({ statusBrakingDriver: 19 });
        listeners.InformationVehicleDrive({ dummy2: 42 });
        refresh();
        assert.strictEqual(logs.length, 2);
        assert.deepStrictEqual(image, pixels(2));
        listeners.InformationVehicleDrive({ dummy2: 17 });
        refresh();
        assert.deepStrictEqual(image, pixels(0));
        listeners.InformationVehicleDrive({ dummy2: 42 });
        refresh();
        assert.deepStrictEqual(image, pixels(-1));
        lost[sources[0].iface]();
        assert(!visible);
        listeners.InformationVehicleDrive({ dummy2: 42 });
        refresh();
        assert(visible);
        time = 1000;
        refresh();
        assert(!visible);
        flags.display = false;
        refresh();
        assert(!cr.ready);
    } finally { await app.stop(); }
    assert.strictEqual(shutdown, 2);
}

integration().then(() => console.log('OK')).catch(e => { console.error(e); process.exitCode = 1; });
