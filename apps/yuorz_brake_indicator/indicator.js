'use strict';

const sources = [
    { iface: 'de.bmw.powertrain.Powertrain', field: 'InformationVehicleDrive', member: 'dummy2' },
    { iface: 'de.bmw.chassis.VehicleStabilizationManagement', field: 'StabilizationManagement', member: 'statusBrakingDriver' }
];

function decoder(source, config) {
    const field = config.fields[source.field];
    const member = field.schema.e.find(entry => entry.n === source.member);
    if (source.member === 'dummy2') {
        const names = member.e;
        const on = 'BLS_MINUS_BETAETIGUNG';
        const off = 'KEINE_BLS_MINUS_BETAETIGUNG';
        if (!Number.isInteger(names[on]) || !Number.isInteger(names[off]) || names[on] === names[off]) {
            throw Error('BLS enum unavailable');
        }
        return raw => {
            if (raw === on || raw === names[on]) return true;
            if (raw === off || raw === names[off]) return false;
            return null;
        };
    }
    if (member.t !== 'UInt8' || member.bw !== 6) throw Error('unexpected driver brake schema');
    // Experimental BimmerVision patterns. Only positive stages can fill the bar.
    return raw => {
        if (!Number.isInteger(raw) || raw < 16 || raw >= 32) return null;
        const level = [0, 1, 3, 7].indexOf(raw & 7);
        return level < 0 ? null : level;
    };
}

const FRESH_MS = 500;
const DEBOUNCE_MS = 100;

function quality(sample, now) {
    if (!sample) return '未受信';
    const age = now - sample.time;
    if (!(age >= 0 && age < FRESH_MS)) return '期限切れ';
    return sample.value === null ? '無効' : '';
}

// Re-evaluate before replacing a sample too: a gap can span the expiry
// boundary between timer ticks. Never latch an old decision during a change.
function detector() {
    const samples = [null, null];
    let candidate = null, since;
    function read(now) {
        const errors = samples.map(s => quality(s, now));
        let reason = errors[0] ? 'BLS' + errors[0] : errors[1] ? 'DSC' + errors[1] : '';
        if (!reason && samples[0].value !== (samples[1].value > 0)) reason = '不一致';
        if (reason) {
            candidate = null;
            return { value: null, reason };
        }
        const pressed = samples[0].value;
        if (candidate !== pressed) {
            candidate = pressed;
            since = now;
        }
        if (now - since < DEBOUNCE_MS) return { value: null, reason: '確認中' };
        return { value: samples[1].value, reason: pressed ? '踏込' : '解放' };
    }
    function update(i, sample, now) {
        read(now);
        samples[i] = sample;
        return read(now);
    }
    return { samples, read, update };
}

function diagnostic(samples, now, result) {
    const values = samples.map(s => {
        if (!s) return '-';
        const raw = typeof s.raw === 'string' ? s.raw.slice(0, 32)
            : typeof s.raw === 'number' ? String(s.raw) : '?';
        return raw + (quality(s, now) ? '!' : '');
    });
    return 'BLS ' + values[0] + ' / DSC ' + values[1] + '  ' + result.reason;
}

const layer = {
    target: 'map', klass: 'overlay', z: 20, x: 210, y: 396, w: 112, h: 26,
    visible: false, exclusive: false, contend: false
};

// Within Cluster+'s compact ICE brake rail. Never take over a stock slot.
const panel = Object.assign({}, layer, { target: 'panel', z: 13, x: 1257, y: 609 });

function pixels(value) {
    const rgba = Buffer.alloc(layer.w * layer.h * 4);
    const active = 0x54e6e0ff, dim = 0x88949fff, edge = 0x10202aff;
    function dot(x, y, color) {
        rgba.writeUInt32BE(color, (y * layer.w + x) * 4);
    }
    for (let y = 2; y <= 23; y++) {
        for (let x = 2; x <= 23; x++) {
            const r = Math.hypot(x - 12.5, y - 12.5);
            if (r < 10) dot(x, y, r >= 8 ? edge : value ? active : r >= 6 ? dim : edge);
        }
    }
    if (value !== -1) {
        for (let i = 0; i < 3; i++) {
            for (let y = 6; y < 20; y++) {
                for (let x = 0; x < 25; x++) {
                    const border = x < 2 || x >= 23 || y < 8 || y >= 18;
                    dot(29 + 28 * i + x, y, border ? edge : i < value ? active : dim);
                }
            }
        }
    }
    return rgba;
}

module.exports = { sources, decoder, detector, diagnostic, layer, panel, pixels };
