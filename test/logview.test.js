'use strict';
// The Log page (logview.js) and its codes for the phone (qrphone.js, tools/qrlog_decode.js): the log file read the way
// the kit writes it, key lines, pages, the page's buttons, and codes that decode back into the log.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const { test, run } = require('./harness');
const LV = require('../apps/teplo/logview');
const QR = require('../apps/teplo/qrphone');

let clock = Date.parse('2026-12-12T06:40:00Z');
const at = (lvl, msg) => { clock += 1000; return new Date(clock).toISOString() + ' ' + lvl + ' ' + msg; };
const SAMPLE = [
    at('INFO', 'Teplo 0.2.0 started: head unit up 41 s, automatic heating on, last switch-off not known'),
    at('INFO', 'watch VehicleCondition: ok'),
    at('INFO', 'loop MAIN 2 fps'),
    at('SDK_INFO', 'something the SDK says'),
    at('SDK_ERROR', 'an SDK error'),
    at('INFO', 'raw ExteriorTemperature: {"temperatureExterior":67}'),
    'a stack line without a time',
    at('INFO', 'state MAIN visible'),
    at('INFO', 'request: driver seat STUFE_2'),
    at('WARN', 'request steering wheel on failed: no steering wheel service (interface not found)'),
    at('INFO', 'plan: driver seat: level 2 for 10 min'),
    at('INFO', 'plan: driver seat: level 2 for 10 min'),
].join('\n') + '\n';

/** A canvas that records what the page draws and the targets it offers. */
function fakeCanvas() {
    const c = { texts: [], targets: [], calls: 0 };
    ['card', 'strokeRoundRect', 'roundRect', 'fillRect', 'circle', 'arc', 'polyline', 'quad'].forEach((k) => { c[k] = function () { c.calls++; return c; }; });
    c.text = (s) => { c.texts.push(String(s)); return 0; };
    c.textWidth = (s, size) => String(s).length * size * 0.5;
    c.target = (x, y, w, h, run, key) => c.targets.push({ key: key, run: run });
    return c;
}
const T = { bg: '#04060a', text: '#f4f7fb', dim: '#8a95a6' };

test('the log file is read as the kit writes it: noise and the SDK\'s chatter left out, repeats folded, key lines marked', () => {
    const e = LV.parse(SAMPLE);
    const texts = e.map((x) => x.text);
    assert.ok(texts.indexOf('loop MAIN 2 fps') < 0 && texts.indexOf('something the SDK says') < 0, 'noise left out');
    assert.ok(texts.indexOf('an SDK error') >= 0, 'an SDK error kept');
    assert.strictEqual(e.filter((x) => /^plan: driver seat/.test(x.text)).length, 1, 'a repeat folded');
    assert.strictEqual(e[e.length - 1].n, 2, 'and counted');
    const key = e.filter((x) => x.key).map((x) => x.text);
    ['Teplo 0.2.0 started', 'watch VehicleCondition', 'raw ExteriorTemperature', 'request: driver seat', 'request steering wheel on failed', 'an SDK error']
        .forEach((k) => assert.ok(key.some((t) => t.indexOf(k) === 0), 'key: ' + k));
    assert.ok(key.indexOf('state MAIN visible') < 0, 'a kit line is not a key line');
    assert.ok(e.every((x) => typeof x.at === 'number' && x.at > 0), 'times');
    assert.deepStrictEqual(LV.parse(''), []);
});

test('the lines go newest first, twelve a page, the page held inside what there is', () => {
    const many = [];
    for (let i = 0; i < 30; i++) many.push(at('INFO', 'plan: note ' + i));
    const e = LV.parse(many.join('\n'));
    const st = { filter: 'key', page: 0 };
    let l = LV.listed(st, e);
    assert.strictEqual(l.pages, 3);
    assert.strictEqual(l.rows[0].text, 'plan: note 29', 'newest first');
    assert.strictEqual(l.rows.length, LV.PER_PAGE);
    st.page = 9; l = LV.listed(st, e);
    assert.strictEqual(st.page, 2, 'held to the last page');
    assert.strictEqual(l.rows.length, 6);
});

test('the page: the car link, the lines and their buttons; key lines or all; back closes it', () => {
    let closed = 0, changed = 0;
    const p = LV.controller({ close: () => closed++, changed: () => changed++ });
    const d = { entries: LV.parse(SAMPLE), links: [['VehicleCondition', 'ok'], ['SteeringWheelClimate', 'interface not found']],
        raw: { ExteriorTemperature: ['{"temperatureExterior":67}'] }, now: clock };
    let cv = fakeCanvas();
    p.draw(cv, T, d);
    const keys = cv.targets.map((x) => x.key);
    ['QR FOR PHONE', 'BACK', 'KEY LINES', 'ALL'].forEach((k) => assert.ok(keys.indexOf(k) >= 0, 'button ' + k));
    assert.ok(keys.indexOf('NEWER') < 0 && keys.indexOf('OLDER') < 0, 'one page of key lines: no NEWER, no OLDER');
    assert.ok(cv.texts.indexOf('interface not found') >= 0, 'a missing service says why');
    assert.ok(cv.texts.indexOf('{"temperatureExterior":67}') >= 0, 'the first raw value');
    assert.ok(cv.texts.indexOf('state MAIN visible') < 0, 'key lines only');
    p.actions.filter('all');
    cv = fakeCanvas(); p.draw(cv, T, d);
    assert.ok(cv.texts.indexOf('state MAIN visible') >= 0, 'all lines');
    p.actions.back();
    assert.strictEqual(closed, 1, 'BACK closes the page');
    assert.ok(changed >= 2, 'every action asks for a new frame');
});

test('QR FOR PHONE: the codes a page at a time, a size round three, and words when none can be made', () => {
    const made = [];
    const p = LV.controller({ qrPages: (size) => { made.push(size); return ['A ' + size, 'B ' + size]; }, qrEncode: (text) => ({ size: 21, get: () => text.length % 2 === 0 }) });
    p.actions.qr();
    let cv = fakeCanvas(); p.draw(cv, T, {});
    assert.strictEqual(p.st.mode, 'qr');
    assert.ok(cv.texts.indexOf('Page 1 of 2') >= 0);
    assert.ok(cv.calls > 21, 'the code drawn');
    p.actions.qrNext(); cv = fakeCanvas(); p.draw(cv, T, {});
    assert.ok(cv.texts.indexOf('Page 2 of 2') >= 0);
    p.actions.qrSize(); p.actions.qrSize(); p.actions.qrSize();
    assert.deepStrictEqual(made, ['medium', 'large', 'small', 'medium'], 'sizes in turn, the codes made again');
    p.actions.back();
    assert.strictEqual(p.st.mode, 'lines', 'BACK from the codes goes to the lines');
    const none = LV.controller({});
    none.actions.qr(); cv = fakeCanvas(); none.draw(cv, T, {});
    assert.ok(cv.texts.some((s) => /No codes here/.test(s)), 'no codes: says why');
    const bad = LV.controller({ qrPages: () => { throw new Error('no file'); } });
    bad.actions.qr(); cv = fakeCanvas(); bad.draw(cv, T, {});
    assert.ok(cv.texts.some((s) => /Could not make the codes: no file/.test(s)));
});

test('the codes carry the log: built from the file the kit writes, decoded back by tools/qrlog_decode.js, a VIN masked', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'teplo-log-'));
    const file = path.join(dir, 'teplo.log');
    fs.writeFileSync(file, SAMPLE + at('INFO', 'raw something: WBA12345678901234') + '\n');
    const pages = QR.build(file, 'medium', 'teplo 0.2.0');
    assert.ok(pages.length >= 1 && pages[0].indexOf(QR.MAGIC + ' d1 teplo 0.2.0 1/') === 0, pages[0].split('\n')[0]);
    const q = QR.encode(pages[0], 'medium');
    assert.strictEqual(q.size, 97, 'medium: version 20');
    const back = QR.decode(pages.join('\n\nsome words\n'), QR.dictionary());
    assert.ok(/request: driver seat STUFE_2/.test(back.text) && /WARN request steering wheel on failed/.test(back.text), back.text);
    assert.ok(back.text.indexOf('WBA12345678901234') < 0 && back.text.indexOf('<VIN>') >= 0, 'VIN masked');
    const out = cp.execFileSync(process.execPath, [path.join(__dirname, '..', 'tools', 'qrlog_decode.js')], { input: pages.join('\n'), encoding: 'utf8' });
    assert.ok(/# teplo 0\.2\.0: pages 1/.test(out) && /plan: driver seat: level 2 for 10 min/.test(out), out);
    fs.rmSync(dir, { recursive: true, force: true });
});

module.exports = () => run('logview');
if (require.main === module) module.exports().then((f) => process.exit(f ? 1 : 0));
