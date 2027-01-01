'use strict';

const prefix = 'https://';
function endpoint(value) {
    if (typeof value !== 'string' || value.length > 128 ||
        !/^https:\/\/[a-zA-Z0-9.-]+(:[0-9]{1,5})?(\/[a-zA-Z0-9._~/-]*)?$/.test(value)) return null;
    try {
        const url = new (require('url').URL)(value);
        return url.hostname && url.port !== '0' ? url : null;
    } catch (e) { return null; }
}

function request(url, body, readJson) {
    return new Promise((resolve, reject) => {
        const req = require('https').request({
            hostname: url.hostname, port: url.port || 443, path: url.pathname,
            method: 'POST', rejectUnauthorized: true,
            headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
        }, res => {
            const ok = res.statusCode >= 200 && res.statusCode < 300;
            if (!readJson || !ok) {
                clearTimeout(timer);
                resolve(readJson ? null : ok);
                return res.destroy();
            }
            const chunks = [];
            let size = 0;
            res.on('error', fail);
            res.on('aborted', fail);
            res.on('data', chunk => {
                size += Buffer.byteLength(chunk);
                if (size > 16384) {
                    clearTimeout(timer);
                    resolve(null);
                    return res.destroy();
                }
                chunks.push(Buffer.from(chunk));
            });
            res.on('end', () => {
                clearTimeout(timer);
                try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
                catch (e) { resolve(null); }
            });
        });
        function fail() {
            clearTimeout(timer);
            reject(new Error('network'));
        }
        const timer = setTimeout(() => { reject(new Error('timeout')); req.destroy(); }, 10000);
        req.on('error', fail);
        req.end(body);
    });
}

function post(url, body) {
    return request(url, body, false);
}

function postJson(url, body) {
    return request(url, body, true);
}

const pairHost = 'mgu-debug.p-yamasoft.jp';
const pairBase = prefix + pairHost + '/pair/';
function isIngest(url) {
    return url && url.hostname === pairHost && url.pathname.startsWith('/ingest/brake/');
}

function wireSettings(ctx, snapshot, send = post, pair = {}) {
    const { ui, settings } = ctx;
    const call = pair.postJson || postJson;
    const delay = pair.delay || (ms => new Promise(resolve => setTimeout(resolve, ms)));
    const now = pair.now || Date.now;
    const result = msg => ui.text('RESULT', msg);
    const current = () => settings.get('uploadUrl');
    function destination() {
        const value = current(), url = endpoint(value);
        ui.text('DESTINATION', url ? '設定済み（' + url.hostname + '）' :
            (value ? 'URL が無効です' : '送信先未設定'));
    }
    let busy = false;
    destination();
    ui.onClick('BTN_PAIR', async () => {
        if (busy) return;
        busy = true;
        const failed = 'ペアリング失敗。もう一度お試しください（停車中のみ）';
        const expired = 'ペアリング期限切れ／失敗。もう一度お試しください（停車中のみ）';
        try {
            result('ペアリング開始中…');
            const started = now();
            const start = await call(endpoint(pairBase + 'start'), JSON.stringify({ app: 'brake' }));
            if (!start || start.ok !== true || typeof start.pairing_id !== 'string' ||
                !start.pairing_id.length || start.pairing_id.length > 128 ||
                typeof start.code !== 'string' || !/^\d{6}$/.test(start.code)) return result(failed);

            const seconds = Number.isFinite(start.expires_in) ?
                Math.max(1, Math.min(300, start.expires_in)) : 300;
            const deadline = started + seconds * 1000;
            const poll = endpoint(pairBase + 'poll');
            const body = JSON.stringify({ pairing_id: start.pairing_id });
            result('スマホで ' + pairHost + '/pair を開き、コード ' + start.code + ' を入力してください');
            while (now() < deadline) {
                await delay(Math.min(3000, deadline - now()));
                if (now() >= deadline) break;
                let reply;
                try { reply = await call(poll, body); }
                catch (e) { continue; }
                if (now() >= deadline || !reply || reply.ok !== true) break;
                if (reply.status === 'pending') continue;
                if (reply.status !== 'approved') break;
                if (!isIngest(endpoint(reply.ingest_url))) return result(failed);
                settings.set('uploadUrl', reply.ingest_url, 'user');
                destination();
                return result('ペアリング完了');
            }
            return result(expired);
        } catch (e) {
            return result(failed);
        } finally {
            busy = false;
        }
    });

    ui.onClick('BTN_SEND', async () => {
        if (busy) return;
        if (!current()) return result('ローカル保存先 oap_<uid>/data/yuorz_brake_indicator.log。「サーバーとペアリング」で設定してください。URL の手入力も可能です（停車中のみ）');
        const url = endpoint(current());
        if (!url) return result('送信先を確認してください（HTTPS のみ）');
        let body;
        try { body = snapshot(); }
        catch (e) { return result('ログ読み込み失敗。送信していません'); }
        if (!body) return result('記録なし。停車中に信号ログを記録してください');
        busy = true;
        try {
            result('送信中…');
            if (await send(url, body)) return result('送信完了');
        } catch (e) { /* Never log request details or server text. */ }
        finally { busy = false; }
        return result('送信失敗。保存済みのログは再送できます');
    });

    // ID7 kit has buttons but no free-text editor. Page through character sets.
    const groups = ['abcdefghij', 'klmnopqrst', 'uvwxyz.-/:', '0123456789', 'ABCDEFGHIJ', 'KLMNOPQRST', 'UVWXYZ_~'];
    let draft, group;
    function refresh() {
        ui.text('DRAFT', prefix + draft);
        for (let i = 0; i < 10; i++) ui.text('CHAR_' + i, groups[group][i] || ' ');
        ui.text('NEXT_GROUP', '文字切替  ' + groups[group]);
    }
    ui.onClick('BTN_URL', () => {
        if (busy) return;
        const url = endpoint(current());
        draft = url && !isIngest(url) ? current().slice(prefix.length) : '';
        group = 0;
        refresh();
        return ui.open('EDITOR');
    });
    ui.onClick('NEXT_GROUP', () => { group = (group + 1) % groups.length; refresh(); });
    for (let i = 0; i < 10; i++) ui.onClick('CHAR_' + i, () => {
        if (draft.length < 120) draft += groups[group][i] || '';
        return ui.text('DRAFT', prefix + draft);
    });
    ui.onClick('DELETE_CHAR', () => { draft = draft.slice(0, -1); return ui.text('DRAFT', prefix + draft); });
    ui.onClick('CLEAR_URL', () => { draft = ''; return ui.text('DRAFT', prefix); });
    ui.onClick('SAVE_URL', () => {
        if (draft && !endpoint(prefix + draft)) return ui.text('DRAFT', 'URL が無効です  ' + prefix + draft);
        settings.set('uploadUrl', draft ? prefix + draft : '', 'user');
        destination();
        result('送信前に送信先を確認してください');
        return ui.close('EDITOR');
    });
}

module.exports = { wireSettings, endpoint, post, postJson };
