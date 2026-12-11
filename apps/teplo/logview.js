'use strict';
/**
 * logview.js - Teplo's log on its page (the Log button on the HMI bar): what Teplo saw of the car and what it did, for
 * the first runs on the car, read on the screen or sent from a phone as QR codes.
 *
 *   left:   the car link: each service Teplo watches (ok, or why not) and the first values the car sent; QR FOR PHONE,
 *           BACK
 *   right:  the log, newest first, a page at a time: key lines (the start, the services, raw values, requests and the
 *           car's answers, the plan's notes, warnings and errors) or all of it; NEWER / OLDER
 *   QR:     the log as codes a phone's camera reads (qrphone.js makes them), a page at a time, three sizes
 *
 *   parse(text)            the log file's text -> [{ at, level, text, key, n }] oldest first (repeats folded into n)
 *   controller(io)         the page's state and actions: io { qrPages(size) -> [text] | null, qrEncode(text, size),
 *                          close(), changed() } -> { st, actions, open(), draw(cv, t, d) }
 *   draw(cv, t, st, d, a)  d { entries, links: [[name, state]], raw: { signal: [json] }, now }
 *
 * No require: drawing only, with the calls the kit's recorder takes (the web demo runs it too). main.js reads the file.
 */

const WARM = '#ff7a1a', WARN = '#ffb020', OK = '#38d27a';
const CARD = [[0, '#141a24'], [1, '#0a0e15']];
const L = { literal: true };
const PER_PAGE = 12;
const NOISE = /^(loop MAIN|display: \d|first frame)/;
const KEY = /^(Teplo \S+ started|watch |raw |request|plan: |tick: |log page)/;
// the first values worth a look on the first run, in the card's order: [signal, what it is]
const FIRST = [['VehicleCondition', 'Car state'], ['ExteriorTemperature', 'Outside'], ['statusSeatHeatingDR', 'Driver seat'],
    ['statusSeatHeatingPS', 'Passenger seat'], ['heatingState', 'Wheel']];
const SIZE_NAME = { large: 'Large', medium: 'Medium', small: 'Small' };
const SIZE_ORDER = ['medium', 'large', 'small'];

/** The log file's lines (the kit writes "<ISO time> <LEVEL> <text>"), oldest first; frame-rate and SDK chatter left out. */
function parse(text) {
    const out = [];
    String(text || '').split('\n').forEach((l) => {
        const m = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z) (\w+) (.*)$/.exec(l);
        if (!m) return;
        const level = m[2], msg = m[3];
        if (NOISE.test(msg) || (/^SDK_/.test(level) && level !== 'SDK_ERROR')) return;
        const last = out[out.length - 1];
        if (last && last.text === msg && last.level === level) { last.n++; last.at = Date.parse(m[1]); return; }
        out.push({ at: Date.parse(m[1]), level: level, text: msg, n: 1,
            key: level === 'WARN' || level === 'ERROR' || level === 'SDK_ERROR' || KEY.test(msg) });
    });
    return out;
}

function hms(ms) { const d = new Date(ms), p = (n) => (n < 10 ? '0' : '') + n; return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()); }

function fit(cv, s, size, w, opts) {
    const o = opts || L;
    if (cv.textWidth(s, size, o) <= w) return s;
    let a = s;
    while (a.length > 2 && cv.textWidth(a + '...', size, o) > w) a = a.slice(0, -1);
    return a + '...';
}

function tap(cv, x, y, w, h, run, key, r) { if (typeof cv.target === 'function') cv.target(x, y, w, h, run, key, r); }

function card(cv, x, y, w, h, title, t) {
    cv.card(x, y, w, h, 12, CARD);
    cv.strokeRoundRect(x, y, w, h, 12, 1, '#ffffff14');
    if (title) cv.text(title.toUpperCase(), x + 20, y + 32, 16, t.dim, { font: 'bold', spacing: 1.2, literal: true });
}

function button(cv, t, x, y, w, h, label, run, primary, off) {
    if (primary && !off) cv.card(x, y, w, h, 10, [[0, '#ff8a33'], [1, '#d4520a']]);
    else cv.roundRect(x, y, w, h, 10, off ? '#ffffff06' : '#ffffff12');
    cv.strokeRoundRect(x, y, w, h, 10, 1, primary && !off ? '#ffffff60' : off ? '#ffffff14' : '#ffffff38');
    cv.text(label, x + w / 2, y + h / 2 + 8, 21, off ? '#ffffff40' : primary ? '#ffffff' : t.text, { align: 'center', font: 'bold', spacing: 0.6, literal: true });
    if (!off) tap(cv, x, y, w, h, run, label, 10);
}

function chip(cv, t, x, y, w, label, on, run) {
    cv.roundRect(x, y, w, 36, 8, on ? '#ff7a1a2a' : '#ffffff0c');
    if (on) cv.strokeRoundRect(x, y, w, 36, 8, 1, '#ff7a1a88');
    cv.text(label, x + w / 2, y + 24, 15, on ? '#ffd0a8' : t.dim, { align: 'center', font: 'bold', spacing: 1, literal: true });
    tap(cv, x, y, w, 36, run, label, 8);
}

/** A code with its quiet zone, centred on cx from y, at most box px a side; whole device pixels a module. */
function drawQr(cv, q, cx, y, box) {
    const sc = cv.textScale || 1, n = q.size + 8, dev = Math.max(1, Math.floor(box * sc / n)), side = dev * n / sc;
    const ox = Math.round((cx - side / 2) * sc), oy = Math.round(y * sc);
    const at = (o, k) => (o + k * dev) / sc;
    cv.fillRect(at(ox, 0), at(oy, 0), side, side, '#ffffff');
    for (let yy = 0; yy < q.size; yy++) {
        for (let xx = 0; xx < q.size;) {
            if (!q.get(xx, yy)) { xx++; continue; }
            let e = xx;
            while (e < q.size && q.get(e, yy)) e++;
            cv.fillRect(at(ox, xx + 4), at(oy, yy + 4), (e - xx) * dev / sc, dev / sc, '#000000');
            xx = e;
        }
    }
    return side;
}

/** The lines the right card shows: key lines or all, newest first, cut into pages. */
function listed(st, entries) {
    const all = (entries || []).filter((e) => st.filter === 'all' || e.key).slice().reverse();
    const pages = Math.max(1, Math.ceil(all.length / PER_PAGE));
    st.page = Math.max(0, Math.min(st.page, pages - 1));
    return { all: all, pages: pages, rows: all.slice(st.page * PER_PAGE, (st.page + 1) * PER_PAGE) };
}

function drawLines(cv, t, st, d, a) {
    /* ---------- left: the car link ---------- */
    card(cv, 24, 56, 452, 444, 'Car link', t);
    const links = d.links || [];
    if (!links.length) cv.text('Not watched yet', 44, 130, 18, t.dim, L);
    links.forEach((l, i) => {
        const y = 124 + i * 28, ok = l[1] === 'ok';
        cv.circle(52, y - 6, 6, ok ? OK : l[1] ? WARN : '#ffffff30');
        cv.text(l[0], 68, y, 18, t.text, L);
        cv.text(fit(cv, l[1] || 'not watched yet', 16, 190), 456, y, 16, ok ? t.dim : WARN, { align: 'right', literal: true });
    });
    cv.text('FIRST VALUES FROM THE CAR', 44, 280, 14, t.dim, { font: 'bold', spacing: 1, literal: true });
    const raw = d.raw || {};
    FIRST.forEach((f, i) => {
        const y = 308 + i * 22, v = raw[f[0]] && raw[f[0]][0];
        cv.text(f[1], 44, y, 15, t.dim, L);
        cv.text(fit(cv, v || 'nothing yet', 15, 300), 156, y, 15, v ? t.text : '#ffffff40', L);
    });
    button(cv, t, 44, 420, 256, 64, 'QR FOR PHONE', a.qr, true);
    button(cv, t, 312, 420, 144, 64, 'BACK', a.back, false);

    /* ---------- right: the log ---------- */
    card(cv, 500, 56, 1080, 444, 'Log', t);
    const l = listed(st, d.entries);
    const from = l.all.length ? st.page * PER_PAGE + 1 : 0, to = Math.min(l.all.length, (st.page + 1) * PER_PAGE);
    cv.text(l.all.length ? from + '-' + to + ' of ' + l.all.length + ', newest first' : '', 580, 88, 16, t.dim, L);
    chip(cv, t, 1290, 62, 170, 'KEY LINES', st.filter !== 'all', () => a.filter('key'));
    chip(cv, t, 1470, 62, 90, 'ALL', st.filter === 'all', () => a.filter('all'));
    if (!l.rows.length) cv.text(st.filter === 'all' ? 'The log is empty' : 'No key lines yet: Teplo has not started on this head unit', 520, 140, 18, t.dim, L);
    l.rows.forEach((e, i) => {
        const y = 128 + i * 25, bad = e.level !== 'INFO' && e.level !== 'DEBUG';
        const c = bad ? WARN : /^request/.test(e.text) ? WARM : e.key ? t.text : t.dim;
        cv.text(hms(e.at), 520, y, 15, t.dim, { font: 'bold', literal: true });
        const text = (bad ? e.level + ' ' : '') + e.text + (e.n > 1 ? '  (x' + e.n + ')' : '');
        cv.text(fit(cv, text, 17, 960), 600, y, 17, c, L);
    });
    button(cv, t, 520, 436, 200, 52, 'NEWER', a.newer, false, st.page === 0);
    button(cv, t, 732, 436, 200, 52, 'OLDER', a.older, false, st.page >= l.pages - 1);
    cv.text('Page ' + (st.page + 1) + ' of ' + l.pages, 1560, 470, 16, t.dim, { align: 'right', literal: true });
}

function drawQrPage(cv, t, st, a) {
    const q = st.qr;
    if (q.code) drawQr(cv, q.code, 262, 56, 444);
    else {
        cv.roundRect(40, 56, 444, 444, 12, '#ffffff08');
        cv.text('No code', 262, 270, 24, t.dim, { align: 'center', font: 'bold', literal: true });
    }
    card(cv, 500, 56, 1080, 444, 'Log for the phone', t);
    cv.text(q.list ? 'Page ' + (q.page + 1) + ' of ' + q.list.length : 'No codes', 520, 140, 32, t.text, { font: 'bold', literal: true });
    const lines = q.note ? [q.note] : ['Point the phone\'s camera at the code, tap its text and copy it.',
        'Paste every page into the chat or an issue. Page 1 has the newest lines.',
        'Every page reads on its own; tools/qrlog_decode.js puts them together.'];
    lines.forEach((s, i) => cv.text(fit(cv, s, 20, 1020), 520, 186 + i * 30, 20, q.note ? WARN : t.dim, L));
    const has = !!(q.list && q.list.length);
    button(cv, t, 520, 300, 240, 64, 'PREVIOUS', a.qrPrev, false, !has || q.page === 0);
    button(cv, t, 772, 300, 240, 64, 'NEXT', a.qrNext, true, !has || q.page >= q.list.length - 1);
    button(cv, t, 1024, 300, 300, 64, 'SIZE: ' + SIZE_NAME[q.size].toUpperCase(), a.qrSize, false, !has && !q.note);
    button(cv, t, 520, 384, 240, 64, 'BACK', a.back, false);
    cv.text(q.size === 'large' ? 'Large: easiest to scan, more pages.' : q.size === 'small' ? 'Small: more text a code, hold the phone steady.'
        : 'Too hard to scan? Try Size: Large.', 1560, 470, 16, t.dim, { align: 'right', literal: true });
}

/** The Log page as main.js shows it: the lines, or the phone's codes. */
function draw(cv, t, st, d, a) { if (st.mode === 'qr') drawQrPage(cv, t, st, a); else drawLines(cv, t, st, d, a); }

/** The page's state and actions; io makes the codes and is told of every change (to draw again). */
function controller(io) {
    const st = { mode: 'lines', filter: 'key', page: 0, qr: { size: 'medium', page: 0, list: null, code: null, note: '' } };
    const q = st.qr;
    function load() {
        q.page = 0; q.code = null; q.note = '';
        try { q.list = io.qrPages ? io.qrPages(q.size) : null; } catch (e) { q.list = null; q.note = 'Could not make the codes: ' + (e && e.message || e); }
        if (!q.list && !q.note) q.note = 'No codes here: they are made from the log file on the car.';
    }
    function code() {
        if (q.code || !q.list || !q.list.length || !io.qrEncode) return;
        try { q.code = io.qrEncode(q.list[q.page], q.size); } catch (e) { q.list = null; q.note = 'Could not draw the code: ' + (e && e.message || e); }
    }
    const done = (fn) => function () { fn.apply(null, arguments); if (io.changed) io.changed(); };
    const actions = {
        back: done(() => { if (st.mode === 'qr') st.mode = 'lines'; else if (io.close) io.close(); }),
        qr: done(() => { st.mode = 'qr'; load(); }),
        filter: done((f) => { st.filter = f; st.page = 0; }),
        older: done(() => { st.page++; }),
        newer: done(() => { st.page = Math.max(0, st.page - 1); }),
        qrPrev: done(() => { if (q.page > 0) { q.page--; q.code = null; } }),
        qrNext: done(() => { if (q.list && q.page < q.list.length - 1) { q.page++; q.code = null; } }),
        qrSize: done(() => { q.size = SIZE_ORDER[(SIZE_ORDER.indexOf(q.size) + 1) % SIZE_ORDER.length]; load(); }),
    };
    return {
        st: st, actions: actions,
        open() { st.mode = 'lines'; st.page = 0; },
        draw(cv, t, d) { if (st.mode === 'qr') code(); draw(cv, t, st, d, actions); },
    };
}

module.exports = { parse, controller, draw, drawQr, listed, PER_PAGE, KEY, FIRST };
