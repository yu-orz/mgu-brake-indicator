'use strict';

const sources = [
    { iface: 'de.bmw.powertrain.Powertrain', field: 'InformationVehicleDrive', member: 'dummy2' },
    { iface: 'de.bmw.chassis.VehicleStabilizationManagement', field: 'StabilizationManagement', member: 'statusBrakingDriver' },
    { iface: 'de.bmw.dass.driverassistanceapplications.TrafficSignDisplayControl',
        field: 'displayDriverAssistanceLongitudinal', member: 'activeFuncLongitudinal' },
    { iface: 'de.bmw.infotainment.vehicle.CDS2',
        field: 'statusLongitudinalAccelerationMassCenter', member: 'longitudinalAccelerationCentreOfGravity' }
];

function decoder(source, config) {
    const field = config.fields[source.field];
    const member = field.schema.e.find(entry => entry.n === source.member);
    if (source.member === 'activeFuncLongitudinal') {
        const names = member.e;
        if (!names || !Number.isInteger(names.XCC_AKTIV)) throw Error('XCC enum unavailable');
        return (raw, active) => {
            if (![true, false, 1, 0].includes(active)) return null;
            if (raw === 'XCC_AKTIV' || raw === names.XCC_AKTIV) return Boolean(active);
            return Object.keys(names).some(k => raw === k || raw === names[k]) ? false : null;
        };
    }
    if (source.member === 'longitudinalAccelerationCentreOfGravity') {
        if (member.t !== 'UInt16') throw Error('unexpected acceleration schema');
        // Cluster+ CDS2 scaling, m/s². Reject reserved and implausible values.
        return raw => Number.isInteger(raw) && raw >= 22500 && raw <= 42500 ? (raw - 32500) * 0.002 : null;
    }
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
const AUTO_DECEL = -1.0; // m/s², experimental proxy, not hydraulic pressure

function quality(sample, now) {
    if (!sample) return '未受信';
    const age = now - sample.time;
    if (!(age >= 0 && age < FRESH_MS)) return '期限切れ';
    return sample.value === null ? '無効' : '';
}

function detector() {
    const samples = sources.map(() => null);
    function read(now, auto) {
        const errors = samples.map(s => quality(s, now));
        let reason = errors[0] ? 'BLS' + errors[0] : errors[1] ? 'DSC' + errors[1] : '';
        if (!reason && samples[0].value !== (samples[1].value > 0)) reason = '不一致';
        if (!reason && samples[0].value) return { value: samples[1].value, reason: '踏込' };
        // Independent, opt-in estimate. Never infer braking from deceleration alone.
        if (auto && !errors[2] && !errors[3] && samples[2].value === true && samples[3].value <= AUTO_DECEL) {
            return { value: 1, reason: 'ACC減速推定' };
        }
        return reason ? { value: null, reason } : { value: 0, reason: '解放' };
    }
    return { samples, read };
}

function diagnostic(samples, now, result) {
    const values = samples.map(s => {
        if (!s) return '-';
        const raw = typeof s.raw === 'string' ? s.raw.slice(0, 32)
            : typeof s.raw === 'number' ? String(s.raw) : '?';
        const flag = s.active === undefined ? '?' : Number(s.active);
        return raw + (s.xcc ? '/' + flag : '') + (quality(s, now) ? '!' : '');
    });
    return 'BLS ' + values[0] + ' / DSC ' + values[1] + ' / XCC ' + values[2] + ' / AX ' + values[3] + '  ' + result.reason;
}

// Cluster+ MAP_LEFT/RIGHT_RECT and CORNER_LEFT/RIGHT_BASE (ID7).
// Keep clear of MAP_SPEED_RECT (ends at x=220) and the central route.
const layer = {
    target: 'map', klass: 'overlay', z: 20, x: 264, y: 406, w: 48, h: 16, fps: 60, guide_hold: false,
    visible: false, exclusive: false, contend: false
};
const mapRight = Object.assign({}, layer, { x: 720 });
const panel = Object.assign({}, layer, { target: 'panel', z: 12, x: 34, y: 668 });
const panelRight = Object.assign({}, panel, { x: 1832, y: 670 });

// refresh compares layouts by identity, including across hello events.
const hudLayouts = new Map();
function hudLayout(targets) {
    const size = /(?:^|,)\s*hud:(\d+)x(\d+)\s*(?:,|$)/.exec(targets || '');
    const width = size ? Number(size[1]) : 480;
    const height = size ? Number(size[2]) : 240;
    const key = width + 'x' + height;
    if (!hudLayouts.has(key)) {
        // On the large HUD keep clear of the stock speed readout.
        const large = key === '800x480';
        const x = large ? 376 : Math.max(0, Math.floor((width - layer.w) / 2));
        const y = large ? 336 : Math.max(0, height - 32);
        hudLayouts.set(key, Object.assign({}, layer, { target: 'hud', z: 0, x, y, yield: true }));
    }
    return hudLayouts.get(key);
}

function pixels(value) {
    const rgba = Buffer.alloc(layer.w * layer.h * 4);
    if (!Number.isInteger(value) || value < 1 || value > 3) return rgba;
    const red = 0xff3838ff, edge = 0x101820ff;
    function dot(x, y, color) {
        rgba.writeUInt32BE(color, (y * layer.w + x) * 4);
    }
    for (let y = 2; y < 14; y++) {
        for (let x = 2; x < 14; x++) {
            const r = Math.hypot(x - 7.5, y - 7.5);
            if (r < 6) dot(x, y, r < 5 ? red : edge);
        }
    }
    for (let i = 0; i < 3; i++) {
        for (let y = 4; y < 12; y++) {
            for (let x = 0; x < 9; x++) {
                const border = x === 0 || x === 8 || y === 4 || y === 11;
                dot(17 + 10 * i + x, y, border ? edge : i < value ? red : 0x53606cff);
            }
        }
    }
    return rgba;
}

module.exports = { sources, decoder, detector, diagnostic, layer, mapRight, panel, panelRight, hudLayout, pixels };
