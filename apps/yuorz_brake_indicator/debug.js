'use strict';

const fs = require('fs');
const path = require('path');
const { clockRaw } = require('./trip');
const ids = ['BLS', 'DSC', 'XCC', 'AX', 'ODO', 'CLOCK'];
const states = ['-', 'shown', 'waiting', 'parked', 'loaded', 'hidden', 'disabled', 'active', 'idle', 'lost', 'ready'];
const reasons = ['踏込', 'ACC減速推定', '解放', '不一致', 'BLS未受信', 'BLS期限切れ', 'BLS無効',
    'DSC未受信', 'DSC期限切れ', 'DSC無効'];
const number = v => Number.isFinite(v) ? v : null;
const choice = (v, allowed) => allowed.includes(v) ? v : null;

// Project both live and persisted data. Never upload generic kit messages, arbitrary
// fields, renderer holder IDs, or free text from signals or the renderer.
function project(row, enums) {
    const event = choice(row.event, ['decision', 'frame', 'target', 'layer', 'disconnected', 'refused']);
    if (!event || !Number.isFinite(row.atMs)) return null;
    const out = { event, atMs: row.atMs };
    if (event === 'frame') {
        return Object.assign(out, { decidedAtMs: number(row.decidedAtMs), value: number(row.value) });
    }
    out.target = choice(row.target, ['map', 'panel', 'hud']);
    out.right = row.right === true;
    out.ready = row.ready === true;
    out.preload = row.preload === true;
    out.targetState = choice(row.targetState, states);
    out.layerState = choice(row.layerState, states);
    if (event !== 'decision') {
        out.reason = choice(row.reason, ['yield', 'target', 'stock', 'hidden', 'busy', 'disabled', 'priority',
            'preempted', 'guide', 'visible', 'owner', 'timeout', 'budget', 'released']);
        return out;
    }
    out.auto = row.auto === true;
    out.value = number(row.value);
    out.reason = choice(row.reason, reasons);
    out.requested = number(row.requested);
    out.signals = {};
    ids.forEach((id, i) => {
        const s = row.signals[id] || {};
        const receivedAtMs = number(s.receivedAtMs);
        const raw = typeof s.raw === 'string' && enums[i] && enums[i].has(s.raw) ? s.raw : number(s.raw);
        const decoded = typeof s.decoded === 'boolean' ? s.decoded : number(s.decoded);
        const sample = { received: receivedAtMs !== null, receivedAtMs, raw, decoded };
        if (id === 'CLOCK' && sample.received) sample.raw = clockRaw(s.raw);
        if (id === 'XCC') sample.functionActive = choice(s.functionActive, [true, false, 0, 1]);
        out.signals[id] = sample;
    });
    return out;
}

function debugLog({ dataDir, spec, log, ui }) {
    let writeFailed = false;
    const enums = [];
    const level = 'BRAKE1';
    function schema(i, source, config) {
        if (i !== 0 && i !== 2) return;
        const member = config.fields[source.field].schema.e.find(m => m.n === source.member);
        enums[i] = new Set(Object.keys(member.e || {}).filter(k => k.length <= 80));
    }
    function write(row) {
        const failed = log.fileLog(level, JSON.stringify(project(row, enums))) === false;
        if (failed && !writeFailed && ui) ui.text('RESULT', 'ログ保存失敗。保存領域を確認してください');
        writeFailed = failed;
    }
    function snapshot() {
        const file = path.join(dataDir, spec.id + '.log');
        const records = [];
        for (const name of [file + '.1', file]) {
            let data;
            try {
                const stat = fs.lstatSync(name);
                if (!stat.isFile() || stat.size > 300 * 1024) throw Error('Invalid log');
                data = fs.readFileSync(name, 'utf8');
            } catch (e) {
                if (e.code === 'ENOENT') continue;
                throw e;
            }
            for (const line of data.split('\n')) {
                const match = /^\d{4}-\d\d-\d\dT[\d:.]+Z BRAKE1 (\{.*\})$/.exec(line);
                if (!match) continue;
                try {
                    const record = project(JSON.parse(match[1]), enums);
                    if (record) records.push(record);
                } catch (e) { /* Ignore incomplete lines. */ }
            }
        }
        return records.length ? JSON.stringify({ schema: 1, app: spec.id, version: spec.version, records }) : null;
    }
    function decision(state, samples, result, auto, requested, trip = {}) {
        const signals = {};
        ids.forEach((id, i) => {
            const s = samples[i] || trip[id] || {};
            signals[id] = { receivedAtMs: s.time, raw: s.raw, decoded: s.value, functionActive: s.active };
        });
        write(Object.assign(state, { signals, auto, requested, value: result.value, reason: result.reason }));
    }
    return { schema, write, decision, snapshot };
}

module.exports = { debugLog };
