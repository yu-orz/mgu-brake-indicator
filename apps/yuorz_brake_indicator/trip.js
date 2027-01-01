'use strict';

const clockFields = ['displayHour', 'displayMinute', 'displaySecond', 'statusDisplayClockTimeDate',
    'displayDateYear', 'displayDateMonth', 'displayDateDay'];

// Keep only numeric data properties. A malformed optional field must not
// become indistinguishable from an omitted one during validation.
function field(payload, key) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return undefined;
    const prop = Object.getOwnPropertyDescriptor(payload, key);
    return prop && (Number.isFinite(prop.value) ? prop.value : null);
}

function clockRaw(payload) {
    const raw = {};
    for (const key of clockFields) {
        const v = field(payload, key);
        if (v !== undefined) raw[key] = v;
    }
    return raw;
}

const unsigned = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;
function clockSeconds(raw) {
    const [h, m, s = 0, status, year, month, day] = clockFields.map(key => raw[key]);
    if (year !== undefined || month !== undefined || day !== undefined) {
        if (!unsigned(year, 2099) || year < 2020 || !unsigned(month, 12) || !month ||
            !unsigned(day, 31) || !day || new Date(Date.UTC(year, month - 1, day)).getUTCDate() !== day) return null;
    }
    if (!unsigned(h, 23) || !unsigned(m, 59) || !unsigned(s, 59) ||
        (status !== undefined && !unsigned(status, 14))) return null;
    return h * 3600 + m * 60 + s;
}

const pad = n => String(n).padStart(2, '0');
const hhmm = minutes => pad(Math.floor(minutes / 60)) + ':' + pad(minutes % 60);

function createTrip(originMs, date = new Date()) {
    let start = hhmm(date.getHours() * 60 + date.getMinutes());
    let synced = false;
    const samples = {};
    function odometer(payload, time) {
        const raw = field(payload, 'mileageKilometre');
        samples.ODO = { time, raw, value: unsigned(raw, 16777214) ? raw : null };
    }
    function clock(payload, time) {
        const raw = clockRaw(payload), value = clockSeconds(raw);
        samples.CLOCK = { time, raw, value };
        if (synced || value === null) return;
        const seconds = value - (time - originMs) / 1000;
        start = hhmm(Math.floor(((seconds % 86400 + 86400) % 86400) / 60));
        synced = true;
    }
    function lost() {
        samples.ODO = samples.CLOCK = null;
    }
    function lines(time) {
        const odo = samples.ODO && samples.ODO.value;
        const minutes = Math.floor((time - originMs) / 60000);
        return [(odo === null || odo === undefined ? '--' : odo) + ' km',
            start + ' +' + (minutes >= 60000 ? '999h+' : hhmm(minutes))];
    }
    return { samples, odometer, clock, lost, lines };
}

module.exports = { createTrip, clockRaw };
