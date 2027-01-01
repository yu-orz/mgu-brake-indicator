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

function post(url, body) {
    return new Promise((resolve, reject) => {
        const req = require('https').request({
            hostname: url.hostname, port: url.port || 443, path: url.pathname,
            method: 'POST', rejectUnauthorized: true,
            headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
        }, res => {
            clearTimeout(timer);
            res.destroy();
            resolve(res.statusCode >= 200 && res.statusCode < 300);
        });
        const timer = setTimeout(() => { req.destroy(); reject(new Error('timeout')); }, 10000);
        req.on('error', () => { clearTimeout(timer); reject(new Error('network')); });
        req.end(body);
    });
}

function wireSettings(ctx, snapshot, send = post) {
    const { ui, settings } = ctx;
    const result = msg => ui.text('RESULT', msg);
    const current = () => settings.get('uploadUrl');
    const destination = () => ui.text('DESTINATION', current() ?
        (endpoint(current()) ? current() : 'URL が無効です') : '送信先未設定');
    let busy = false;
    destination();
    ui.onClick('BTN_SEND', async () => {
        if (busy) return;
        if (!current()) return result('ローカル保存先 oap_<uid>/data/yuorz_brake_indicator.log。「送信先 URL を編集」で設定してください（停車中のみ）');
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
        draft = endpoint(current()) ? current().slice(prefix.length) : '';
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

module.exports = { wireSettings, endpoint, post };
