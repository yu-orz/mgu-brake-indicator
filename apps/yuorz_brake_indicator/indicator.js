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

// null = hide, 0 = released, -1 = switch only, 1..3 = relative stage.
function state(samples, now, levels) {
    const sw = samples[0], stage = samples[1];
    if (!sw || now - sw.time >= 1000 || sw.value === null) return null;
    if (!sw.value) return 0;
    if (levels && stage && stage.value > 0 && now - stage.time < 500) return stage.value;
    return -1;
}

const layer = {
    target: 'map', klass: 'overlay', x: 210, y: 396, w: 112, h: 26,
    visible: false, exclusive: false, contend: false
};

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

module.exports = { sources, decoder, state, layer, pixels };
