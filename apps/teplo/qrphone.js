'use strict';
/**
 * qrphone.js - the log as QR codes a phone's own camera reads (the Log page's QR FOR PHONE; logview.js draws them): adapted from the owner's
 * Ogni app (MIT, apps/ogni/qrphone.js), where the kit's own QR log (raw deflate in the codes) showed nothing in an
 * iPhone's camera (2026-12-04): here the same compressed lines go as Base64 text, which the camera shows and copies.
 * Paste every page's text into the chat or an issue; `node tools/qrlog_decode.js` turns it back into the log.
 *
 * A code: "TEPLOLOG1 d<dictionary> <app> <version> <page>/<pages>", a newline, then the Base64 of that page's lines
 * compressed (raw deflate with the kit's preset dictionary, kit/qrlog-dict-<n>.txt). In a page a line's time is
 * "+<seconds> " after the line before (the first keeps hh:mm:ss). Each page is compressed on its own, so any page reads
 * without the others; page 1 has the newest lines.
 *
 *   pages(text, size, app, dict)  the log cut into codes' text, the newest on page 1: [string]
 *   decode(pasted, dict)           the pasted text of any pages, in any order -> { text, pages, of, missing, bad, app }
 *   build(file, size, app)         pages() of the kit's short form of the log file (qrlog.logText): [string]
 *   encode(text, size)             one code (the kit's qr.js): { size, get(x, y) }
 *
 * Plain Node 8 (ES2017), as the rest of the app.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const MAGIC = 'TEPLOLOG1';
// the kit's code sizes (qrlog.js SIZES: Large / Medium / Small), with their byte capacity at error correction L
// (qr.capacity), so the pages can be cut without loading the kit
const SIZES = {
    large: { version: 15, cap: 520, label: 'Large' },
    medium: { version: 20, cap: 858, label: 'Medium' },
    small: { version: 30, cap: 1732, label: 'Small' },
};
const ORDER = ['large', 'medium', 'small'];
const MAX_PAGES = 10;
// the kit's compression dictionary (it never changes once published; a new one gets the next number)
const DICT = 1;

/** The kit's dictionary file: kit/ next to this file in the built app, kit/runtime in the repository; null without it. */
function dictionary() {
    const tries = [path.join(__dirname, 'kit', 'qrlog-dict-' + DICT + '.txt'), path.join(__dirname, '..', '..', 'kit', 'runtime', 'qrlog-dict-' + DICT + '.txt')];
    for (let i = 0; i < tries.length; i++) { try { return fs.readFileSync(tries[i]); } catch (e) { /* next */ } }
    return null;
}

/** A page's lines with each time after the first as "+<seconds>" since the line before (a step back: the time again). */
function relTimes(lines) {
    let last = null;
    return lines.map((l) => {
        const m = /^(\d\d):(\d\d):(\d\d) (.*)$/.exec(l);
        if (!m) return l;
        const t = +m[1] * 3600 + +m[2] * 60 + +m[3], out = last === null || t < last ? l : '+' + (t - last) + ' ' + m[4];
        last = t;
        return out;
    });
}
/** relTimes undone: "+<seconds> " lines back to hh:mm:ss. */
function absTimes(lines) {
    let last = null;
    const two = (n) => ('0' + n).slice(-2);
    return lines.map((l) => {
        const m = /^(\d\d):(\d\d):(\d\d) /.exec(l), r = /^\+(\d+) (.*)$/.exec(l);
        if (m) { last = +m[1] * 3600 + +m[2] * 60 + +m[3]; return l; }
        if (r && last !== null) {
            last += +r[1];
            const t = last % 86400;
            return two(Math.floor(t / 3600)) + ':' + two(Math.floor(t / 60) % 60) + ':' + two(t % 60) + ' ' + r[2];
        }
        return l;
    });
}

const pack = (lines, dict) => zlib.deflateRawSync(Buffer.from(relTimes(lines).join('\n'), 'utf8'), dict ? { level: 9, dictionary: dict } : { level: 9 });
const b64len = (n) => 4 * Math.ceil(n / 3);
const head = (dict, app) => MAGIC + ' d' + (dict ? DICT : 0) + ' ' + String(app || 'app').replace(/\s+/g, ' ').trim();

/**
 * The log cut into pages, each the most whole lines whose Base64 fits the size's code, from the newest back: page 1 has
 * the newest lines, the oldest are left out past MAX_PAGES. app: "<id> <version>". -> [string] (header line + Base64)
 */
function pages(text, size, app, dict) {
    const top = (n, of) => head(dict, app) + ' ' + n + '/' + of + '\n';
    const room = SIZES[size].cap - Buffer.byteLength(top(MAX_PAGES, MAX_PAGES));
    const fits = (ls) => b64len(pack(ls, dict).length) <= room;
    const lines = String(text || '').split('\n').filter((l) => l.length);
    // each page starts with its day (the "-- date" line before its first line), so every page reads alone
    const days = [];
    lines.forEach((l, i) => { days[i] = /^-- /.test(l) ? null : (i && (/^-- /.test(lines[i - 1]) ? lines[i - 1] : days[i - 1])) || null; });
    const part = (a, b) => (days[a] ? [days[a]] : []).concat(lines.slice(a, b));
    const rev = [];
    let end = lines.length;
    while (end > 0 && rev.length < MAX_PAGES) {
        if (!fits(part(end - 1, end))) { end--; continue; }        // one line too long alone: left out
        let lo = 1, hi = end;                                       // the most lines ending at `end` that fit
        while (lo < hi) {
            const mid = Math.ceil((lo + hi) / 2);
            if (fits(part(end - mid, end))) lo = mid; else hi = mid - 1;
        }
        rev.push(pack(part(end - lo, end), dict));
        end -= lo;
    }
    if (!rev.length) rev.push(pack(['(the log is empty)'], dict));
    return rev.map((z, i) => top(i + 1, rev.length) + z.toString('base64'));
}

/**
 * The pasted text of one or more pages (any order, extra words, wrapped lines or spaces in the Base64 are fine) back
 * into the log, oldest first. dict: the dictionary the header names (d1); a page that does not inflate is in `bad`.
 */
function decode(pasted, dict) {
    const re = new RegExp(MAGIC + ' d(\\d+) (.+?) (\\d+)/(\\d+)\\s*\\n?', 'g');
    const src = String(pasted || '');
    const found = [];
    let m;
    while ((m = re.exec(src)) !== null) found.push({ at: m.index, end: re.lastIndex, d: +m[1], app: m[2], n: +m[3], of: +m[4] });
    const byPage = {};
    let of = 0;
    const bad = [];
    found.forEach((f, i) => {
        const body = src.slice(f.end, i + 1 < found.length ? found[i + 1].at : src.length);
        // the Base64 run at the start of the body (a chat or a mail may wrap it or add words after it)
        const run = /^[\sA-Za-z0-9+/=]*/.exec(body)[0].replace(/\s+/g, '');
        of = Math.max(of, f.of);
        try {
            const z = Buffer.from(run, 'base64');
            const raw = zlib.inflateRawSync(z, f.d && dict ? { dictionary: dict } : {}).toString('utf8');
            byPage[f.n] = { app: f.app, lines: absTimes(raw.split('\n')) };
        } catch (e) { bad.push(f.n); }
    });
    const have = Object.keys(byPage).map(Number).sort((a, b) => b - a);      // the highest page has the oldest lines
    const missing = [];
    for (let n = 1; n <= of; n++) if (!byPage[n] && bad.indexOf(n) < 0) missing.push(n);
    // every page starts with its day line: once is enough where the day goes on from the page before
    let day = null;
    const out = [];
    have.forEach((n) => byPage[n].lines.forEach((l) => {
        if (/^-- /.test(l)) { if (l === day) return; day = l; }
        out.push(l);
    }));
    const text = out.join('\n');
    return { text: text, pages: have.slice().reverse(), of: of, missing: missing, bad: bad, app: have.length ? byPage[have[0]].app : null };
}

/** One of the kit's runtime modules: kit/ next to this file in the built app, kit/runtime in the repository. */
function kit(name) {
    try { return require(path.join(__dirname, 'kit', name)); } catch (e) { return require(path.join(__dirname, '..', '..', 'kit', 'runtime', name)); }
}

/** The log file's pages for the phone, in the kit's short form (times hh:mm:ss UTC, noise left out, a VIN masked). */
function build(file, size, app) { return pages(kit('qrlog').logText(file), size, app, dictionary()); }

/** One page's code, at the size's QR version and error correction L. */
function encode(text, size) { return kit('qr').encode(Buffer.from(text, 'utf8'), { version: SIZES[size].version, ecl: 'L' }); }

module.exports = { pages, decode, build, encode, dictionary, relTimes, absTimes, SIZES, ORDER, MAGIC, MAX_PAGES };
