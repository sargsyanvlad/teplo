'use strict';
/**
 * page.js - Teplo's page on the BMW screen (the kit's 1600 x 520 canvas, shown y 44..512). Drawing only: main.js
 * hands in the view (heat.js view() and the settings) and the actions. Only the calls the kit's recorder takes
 * (kit/runtime/record.js: no convex, quad instead): the car's renderer draws from the recording.
 *
 *   left:   the outside temperature, automatic heating on / off and its thresholds, the car's state,
 *           Heat now / Stop (touch; the HMI bar has the same two buttons)
 *   right:  the driver seat, the passenger seat, the steering wheel: what the car says (three heat lines lit per
 *           level, the wheel's ring) and Teplo's part (its level, the minutes left, then what); under them the
 *           last notes with their times
 */
const H = require('./heat');

const WARM = '#ff7a1a', COLD = '#5cb8ff', OK = '#38d27a';
const CARD = [[0, '#141a24'], [1, '#0a0e15']];
const COND_WORDS = { 1: 'parked', 2: 'parked', 3: 'parked', 5: 'off (residing)', 7: 'ignition on', 8: 'getting ready', 10: 'ready', 12: 'switching off' };
const L = { literal: true };

function tap(cv, x, y, w, h, run, key, r) { if (typeof cv.target === 'function') cv.target(x, y, w, h, run, key, r); }

function card(cv, x, y, w, h, title, t) {
    cv.card(x, y, w, h, 12, CARD);
    cv.strokeRoundRect(x, y, w, h, 12, 1, '#ffffff14');
    if (title) cv.text(title.toUpperCase(), x + 20, y + 32, 16, t.dim, { font: 'bold', spacing: 1.2, literal: true });
}

function button(cv, t, x, y, w, h, label, run, primary) {
    if (primary) cv.card(x, y, w, h, 10, [[0, '#ff8a33'], [1, '#d4520a']]);
    else cv.roundRect(x, y, w, h, 10, '#ffffff12');
    cv.strokeRoundRect(x, y, w, h, 10, 1, primary ? '#ffffff60' : '#ffffff38');
    cv.text(label, x + w / 2, y + h / 2 + 9, 24, primary ? '#ffffff' : t.text, { align: 'center', font: 'bold', spacing: 0.6, literal: true });
    tap(cv, x, y, w, h, run, label, 10);
}

/** Three heat lines over a seat or the wheel, the first n lit (n null: not known, all dashed dim). */
function heatLines(cv, cx, top, n, t) {
    for (let i = 0; i < 3; i++) {
        const x = cx - 40 + i * 40, lit = typeof n === 'number' && i < n;
        const pts = [];
        for (let j = 0; j <= 12; j++) pts.push([x + Math.sin(j / 12 * Math.PI * 2) * 7, top + j * 5]);
        cv.polyline(pts, lit ? 6 : 3, lit ? WARM : n === null ? '#ffffff22' : '#ffffff40');
    }
}

function seatIcon(cv, cx, y, on) {
    const c = on ? '#d9dee6' : '#6c7584';
    cv.quad([[cx - 30, y + 60], [cx - 10, y + 60], [cx - 24, y + 6], [cx - 42, y + 2]], c);    // the back, leaning back
    cv.roundRect(cx - 46, y - 12, 20, 14, 6, c);                                               // the head rest
    cv.roundRect(cx - 32, y + 52, 74, 18, 8, c);                                               // the cushion
}

function wheelIcon(cv, cx, cy, on) {
    const c = on ? '#d9dee6' : '#6c7584';
    cv.arc(cx, cy, 30, 38, 0, 360, c);
    cv.fillRect(cx - 30, cy - 4, 60, 8, c);
    cv.fillRect(cx - 4, cy, 8, 30, c);
}

function mins(ms) { return Math.max(1, Math.ceil(ms / 60000)); }

/** Teplo's part in a channel, in words. */
function teploLine(c, cfg) {
    const p = c.teplo;
    if (!p) return { text: 'Teplo: nothing set', color: null };
    if (p.unverified) return { text: 'Teplo asked for ' + H.said(c.k, p.want) + ' (no status from the car)', color: null };
    if (p.done) {
        const why = { hand: 'left to you (changed by hand)', refused: 'the car did not take it', failed: 'could not send it', noanswer: 'the car did not answer',
            halt: 'stopped (Stop all)', limit: 'stopped (too many requests)' }[p.end];
        return { text: 'Teplo: ' + (why || 'done'), color: null };
    }
    if (p.stage === 'off') return { text: 'Teplo: switching off', color: COLD };
    if (!p.ok) return { text: 'Teplo: asking for ' + H.said(c.k, p.want), color: WARM };
    if (p.left === null) return { text: 'Teplo: ' + H.said(c.k, p.want) + ' for the drive', color: WARM };
    const then = c.k === 'SW' ? 'then off' : cfg.seatThen === 'off' ? 'then off' : cfg.seatThen === 'one' && p.want > 1 ? 'then level 1' : 'then stays';
    return { text: 'Teplo: ' + H.said(c.k, p.want) + ', ' + mins(p.left) + ' min, ' + then, color: WARM };
}

function clock(ms) { const d = new Date(ms), p = (n) => (n < 10 ? '0' : '') + n; return p(d.getHours()) + ':' + p(d.getMinutes()); }

/** Cuts a line to fit w px at size (with an ellipsis). */
function fit(cv, s, size, w) {
    if (cv.textWidth(s, size, L) <= w) return s;
    let a = s;
    while (a.length > 4 && cv.textWidth(a + '...', size, L) > w) a = a.slice(0, -1);
    return a + '...';
}

function draw(cv, t, v, a, now) {
    const cfg = v.cfg;
    /* ---------- left: outside, automatic heating, the car, the buttons ---------- */
    card(cv, 24, 56, 452, 444, 'Outside', t);
    const out = v.outside;
    const cold = typeof out === 'number' && (out < cfg.seatsBelow || (cfg.wheel && out < cfg.wheelBelow));
    cv.text(typeof out === 'number' ? H.degrees(out) : '--', 44, 162, 80, typeof out === 'number' ? (cold ? COLD : t.text) : t.dim, { font: 'num', literal: true });
    const sub = typeof out !== 'number' ? 'no temperature from the car' : !cfg.auto ? (cold ? 'cold' : 'not cold')
        : cold ? 'cold: heating at the start' : 'not cold enough to heat';
    cv.text(sub, 46, 196, 20, t.dim, L);

    const on = cfg.auto && !v.halted;
    cv.roundRect(44, 214, 412, 50, 10, on ? '#ff7a1a22' : '#ffffff0c');
    cv.text(v.halted ? 'STOP ALL: NOTHING IS SENT' : on ? 'HEATS BY ITSELF: ON' : 'HEATS BY ITSELF: OFF', 62, 247, 20, on ? WARM : t.dim, { font: 'bold', spacing: 1, literal: true });
    cv.text(fit(cv, 'Seats below ' + H.degrees(cfg.seatsBelow) + (cfg.wheel ? ', wheel below ' + H.degrees(cfg.wheelBelow) : ', wheel off'), 19, 412), 46, 298, 19, t.text, L);
    cv.text(fit(cv, on ? (cfg.offMin ? 'Not again after a stop under ' + cfg.offMin + ' min' : 'At every start') : 'Turn it on in Settings', 19, 412), 46, 326, 19, t.dim, L);
    cv.text('Car: ' + (v.cond === undefined ? 'state not known' : COND_WORDS[v.cond] || 'state ' + v.cond), 46, 354, 19, t.dim, L);

    button(cv, t, 44, 384, 200, 96, 'HEAT NOW', a.heat, true);
    button(cv, t, 256, 384, 200, 96, 'STOP', a.stop, false);

    /* ---------- right: the three channels ---------- */
    const cw = 352, cy = 56, ch = 262;
    v.channels.forEach((c, i) => {
        const x = 500 + i * (cw + 12), mid = x + cw / 2;
        card(cv, x, cy, cw, ch, c.name, t);
        const st = c.status, lit = c.k === 'SW' ? (st === true ? 3 : st === false ? 0 : null) : st;
        heatLines(cv, mid, cy + 52, lit, t);
        if (c.k === 'SW') wheelIcon(cv, mid, cy + 158, st === true);
        else seatIcon(cv, mid, cy + 124, typeof st === 'number' && st > 0);
        const carSays = c.k === 'SW' && c.coded === false ? 'not coded on this car' : 'Car: ' + H.said(c.k, st);
        cv.text(carSays, x + 20, cy + 222, 21, typeof st === 'number' && st > 0 || st === true ? t.text : t.dim, L);
        const tl = teploLine(c, cfg);
        cv.text(fit(cv, tl.text, 18, cw - 40), x + 20, cy + 248, 18, tl.color || t.dim, L);
    });

    /* ---------- right, under: the last notes ---------- */
    card(cv, 500, 330, 1080, 170, 'Last', t);
    const notes = v.notes.slice(-4).reverse();
    if (!notes.length) cv.text('Nothing yet: Teplo waits for the next drive', 520, 400, 19, t.dim, L);
    notes.forEach((n, i) => {
        cv.text(clock(n.at), 520, 398 + i * 28, 18, i ? t.dim : OK, { font: 'bold', literal: true });
        cv.text(fit(cv, n.text, 19, 960), 590, 398 + i * 28, 19, i ? t.dim : t.text, L);
    });
    cv.text('Teplo ' + (v.version || ''), 1564, 488, 14, '#ffffff40', { align: 'right', literal: true });
}

module.exports = { draw, teploLine };
