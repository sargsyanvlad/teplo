'use strict';
// The plan (apps/teplo/heat.js) through drives in a simulated car: when it heats, what, how long, and when it leaves
// a channel alone.
const assert = require('assert');
const { test, run } = require('./harness');
const F = require('./fakes');
const H = F.H;

const seat = (side, level) => ({ kind: 'seat', side: side, level: level });
const wheel = (on) => ({ kind: 'wheel', on: on });
const has = (w, re) => assert.ok(w.notes().some((n) => re.test(n)), 'a note ' + re + ' in:\n  ' + w.notes().join('\n  '));

test('the settings: defaults, choices as strings, auto levels', () => {
    const c = H.config(() => undefined);
    assert.deepStrictEqual(c, { auto: false, seatsBelow: 5, wheelBelow: 5, driver: 'auto', passenger: 0, l2Below: 0, l3Below: -10,
        seatMin: 10, seatThen: 'one', wheel: true, wheelMin: 15, offMin: 15 });
    const s = { auto: true, seatsBelow: '-3', driver: '3', passenger: 'auto', seatMin: 'drive', seatThen: 'off', wheel: false, offMin: '0', l2Below: 'x' };
    const d = H.config((k) => s[k]);
    assert.strictEqual(d.seatsBelow, -3); assert.strictEqual(d.driver, 3); assert.strictEqual(d.passenger, 'auto');
    assert.strictEqual(d.seatMin, 0, 'the whole drive'); assert.strictEqual(d.seatThen, 'off'); assert.strictEqual(d.wheel, false);
    assert.strictEqual(d.offMin, 0); assert.strictEqual(d.l2Below, 0, 'a bad value: the default');
    assert.strictEqual(H.config((k) => ({ driver: 'off' })[k]).driver, 0);
    assert.strictEqual(H.config((k) => ({ driver: '7' })[k]).driver, 'auto', 'out of range: the default');
    [[-15, 3], [-10.5, 3], [-10, 2], [-0.5, 2], [0, 1], [4, 1]].forEach((p) => assert.strictEqual(H.levelFor(p[0], c), p[1], String(p[0])));
    assert.strictEqual(H.degrees(-3.5), '-3.5 °C'); assert.strictEqual(H.degrees(4), '+4 °C'); assert.strictEqual(H.degrees(0), '0 °C');
});

test('off by default: a cold start sends nothing and says why', () => {
    const w = F.world({ settings: { auto: undefined } });
    w.outside(-8);
    w.drive();
    assert.deepStrictEqual(w.step(30), []);
    has(w, /automatic heating is off \(Settings\)/);
});

test('a cold start: the driver seat by the temperature, the wheel on; the passenger seat off by default', () => {
    [[-3, 2], [-14, 3], [3, 1]].forEach((p) => {
        const w = F.world();
        w.outside(p[0]);
        w.drive();
        const r = w.step(5);
        assert.deepStrictEqual(r, [seat('DR', p[1]), wheel(true)], String(p[0]));
        has(w, /a cold start/);
        assert.deepStrictEqual(w.step(30), [], 'taken: nothing more');
    });
});

test('not cold: nothing; the passenger seat and fixed levels when set', () => {
    const w = F.world();
    w.outside(7);
    w.drive();
    assert.deepStrictEqual(w.step(10), []);
    has(w, /not cold: \+7 °C outside \(seats below \+5 °C, wheel below \+5 °C\)/);
    const v = F.world({ settings: { driver: '3', passenger: '1', wheel: false } });
    v.outside(2);
    v.drive();
    assert.deepStrictEqual(v.step(5), [seat('DR', 3), seat('PS', 1)]);
    const u = F.world({ settings: { seatsBelow: '0', wheelBelow: '10' } });
    u.outside(4);
    u.drive();
    assert.deepStrictEqual(u.step(5), [wheel(true)], 'only the wheel: its own threshold');
});

test('no outside temperature: waits up to 3 min after the start, then says so', () => {
    const w = F.world();
    w.drive();
    assert.deepStrictEqual(w.step(170), []);
    assert.ok(!w.notes().some((n) => /no outside temperature/.test(n)));
    w.step(15);
    has(w, /the car sent no outside temperature: no automatic heating this drive/);
    const v = F.world();
    v.drive();
    v.step(60);
    v.outside(-5);
    assert.deepStrictEqual(v.step(3), [seat('DR', 2), wheel(true)], 'a late temperature within the window');
});

test('a short stop: off less than the setting since the car was seen switching off: no heating; longer: heating', () => {
    const w = F.world({ uptimeS: 30 });
    w.outside(-5);
    w.s.cond = 10;
    assert.deepStrictEqual(w.step(3), [seat('DR', 2), wheel(true)], 'the head unit started with the car');
    w.s.cond = 12; w.step(1);
    assert.ok(w.offAt, 'the switch-off time goes to the journal');
    w.s.cond = 5; w.step(1);
    w.s.seats.DR = 0; w.s.wheel.on = false;
    w.now += 5 * 60000;
    w.s.cond = 10;
    assert.deepStrictEqual(w.step(20), []);
    has(w, /no automatic heating: a short stop \(off 5 min, a new drive after 15 min\)/);
    w.s.cond = 12; w.step(1);
    w.now += 20 * 60000;
    w.s.cond = 10;
    assert.deepStrictEqual(w.step(3), [seat('DR', 2), wheel(true)]);
    // the journal's switch-off survives the head unit sleeping; an app woken with the car off keeps it
    const v = F.world({ offAt: 1e12 - 4 * 60000, uptimeS: 20 });
    v.outside(-5);
    v.s.cond = 5; v.step(1);
    v.s.cond = 10;
    assert.deepStrictEqual(v.step(5), []);
    has(v, /a short stop/);
    const night = F.world({ offAt: 1e12 - 9 * 3600000, uptimeS: 20 });
    night.outside(-5);
    night.s.cond = 5; night.step(1);
    night.s.cond = 10;
    assert.deepStrictEqual(night.step(3), [seat('DR', 2), wheel(true)], 'a night parked');
});

test('started during a drive: no automatic heating until the next one; at a boot it heats', () => {
    const w = F.world({ uptimeS: 3600 });
    w.outside(-5);
    w.s.cond = 10;
    assert.deepStrictEqual(w.step(20), []);
    has(w, /Teplo started during a drive/);
    w.s.cond = 8; w.step(2); w.s.cond = 10;
    assert.deepStrictEqual(w.step(5), [], 'drive readiness again without a switch-off: the same drive');
    w.s.cond = 5; w.step(1); w.now += 3600000; w.s.cond = 10;
    assert.deepStrictEqual(w.step(3), [seat('DR', 2), wheel(true)], 'the next drive');
});

test('the car does not take a request: asked once more, then left alone; a car without status: asked once, nothing after', () => {
    const w = F.world({ settings: { wheel: false } });
    w.takes = false;
    w.outside(-3);
    w.drive();
    assert.deepStrictEqual(w.step(5), [seat('DR', 2)]);
    assert.deepStrictEqual(w.step(5), [seat('DR', 2)], 'once more after 6 s');
    assert.deepStrictEqual(w.step(60), []);
    has(w, /driver seat: the car did not take level 2 \(it shows off\); left alone/);
    const b = F.world({ settings: { wheel: false } });
    b.blind = true;
    b.s.seats = { DR: null, PS: null };
    b.outside(-3);
    b.drive();
    assert.deepStrictEqual(b.step(3), [seat('DR', 2)]);
    assert.deepStrictEqual(b.step(20 * 60), [], 'no status: never touched again');
    has(b, /the car sends no status: Teplo cannot check it and changes nothing more/);
});

test('after their time: the seat to level 1, the wheel off; "off" and "keep"; nothing after that', () => {
    const w = F.world();
    w.outside(-12);
    w.drive();
    assert.deepStrictEqual(w.step(3), [seat('DR', 3), wheel(true)]);
    assert.deepStrictEqual(w.step(9 * 60 + 50), []);
    assert.deepStrictEqual(w.step(15), [seat('DR', 1)], '10 min: down to level 1');
    has(w, /driver seat: 10 min passed, to level 1/);
    assert.deepStrictEqual(w.step(4 * 60 + 40), []);
    assert.deepStrictEqual(w.step(15), [wheel(false)], '15 min: the wheel off');
    assert.deepStrictEqual(w.step(3600), [], 'done');
    const off = F.world({ settings: { seatThen: 'off', wheel: false, seatMin: '5' } });
    off.outside(-3); off.drive(); off.step(3);
    assert.deepStrictEqual(off.step(5 * 60), [seat('DR', 0)]);
    const keep = F.world({ settings: { seatThen: 'keep', wheel: false } });
    keep.outside(-3); keep.drive(); keep.step(3);
    assert.deepStrictEqual(keep.step(3600), []);
    has(keep, /driver seat: 10 min passed, left at level 2/);
    const one = F.world({ settings: { wheel: false } });
    one.outside(3); one.drive();
    assert.deepStrictEqual(one.step(3), [seat('DR', 1)]);
    assert.deepStrictEqual(one.step(3600), [], 'already level 1: stays');
    const whole = F.world({ settings: { seatMin: 'drive', wheelMin: 'drive' } });
    whole.outside(-3); whole.drive(); whole.step(3);
    assert.deepStrictEqual(whole.step(3 * 3600), [], 'the whole drive');
});

test('a change by hand wins: nothing is set back; a seat already as warm or warmer and a wheel already on are left', () => {
    const w = F.world();
    w.outside(-3);
    w.drive();
    w.step(3);
    w.s.seats.DR = 0;
    w.s.wheel.on = false;
    w.step(2);
    has(w, /driver seat: changed by hand to off, left as you set it/);
    has(w, /steering wheel: changed by hand to off, left as you set it/);
    assert.deepStrictEqual(w.step(3600), [], 'nothing after');
    const v = F.world();
    v.s.seats.DR = 3;
    v.s.wheel.on = true;
    v.outside(-3);
    v.drive();
    assert.deepStrictEqual(v.step(3600), []);
    has(v, /driver seat: already level 3, left as it is/);
    has(v, /steering wheel: already on, left as it is/);
    const n = F.world();
    n.s.wheel.coded = false;
    n.outside(-3);
    n.drive();
    assert.deepStrictEqual(n.step(5), [seat('DR', 2)]);
    has(n, /its heating is not coded on this car/);
});

test('a switch-off ends the cycle; nothing is sent outside ignition on and drive-ready', () => {
    const w = F.world();
    w.outside(-3);
    w.drive();
    w.step(3);
    w.s.cond = 12;
    assert.deepStrictEqual(w.step(3600), []);
    has(w, /the car is switching off: the cycle ends/);
    const v = F.world();
    v.outside(-3);
    v.drive();
    v.s.cond = 8;                    // drive readiness starting: nothing goes yet
    assert.deepStrictEqual(v.step(5), []);
    v.s.cond = 10;
    assert.deepStrictEqual(v.step(2), [seat('DR', 2), wheel(true)]);
    const u = F.world();
    u.outside(-3);
    u.s.cond = 99;                   // a state not known (car.js gives undefined): the plan waits
    u.s.cond = undefined;
    assert.deepStrictEqual(u.step(10), []);
});

test('Heat now: the settings\' levels whatever the temperature and the switch; Stop: off only what is still as Teplo set it', () => {
    const w = F.world({ settings: { auto: false, passenger: '1' } });
    w.outside(12);
    w.s.cond = 7;
    w.step(1);
    w.plan.heatNow(w.now, w.s, w.cfg);
    assert.deepStrictEqual(w.step(1), [seat('DR', 1), seat('PS', 1), wheel(true)], 'auto at +12: level 1');
    w.s.seats.PS = 2;                // the passenger turned it up
    w.step(2);
    w.plan.stop(w.now, w.s);
    assert.deepStrictEqual(w.step(1), [seat('DR', 0), wheel(false)], 'the passenger seat stays as set by hand');
    has(w, /Stop: what Teplo turned on goes off/);
    assert.deepStrictEqual(w.step(600), []);
    const x = F.world();
    x.s.cond = 5;
    x.step(1);
    x.plan.heatNow(x.now, x.s, x.cfg);
    assert.deepStrictEqual(x.step(5), [], 'the car off: nothing');
    has(x, /Heat now: the car is not on/);
    const y = F.world();
    y.s.cond = 10; y.step(1);
    y.plan.heatNow(y.now, y.s, y.cfg);
    assert.deepStrictEqual(y.step(1), [seat('DR', 2), wheel(true)], 'no temperature: auto is level 2');
    y.plan.stop(y.now, y.s); y.step(1);
    y.plan.stop(y.now, y.s);
    has(y, /Stop: nothing of Teplo's is on/);
});

test('Stop all: every channel dropped, nothing sent until it ends, Heat now refused meanwhile', () => {
    const w = F.world();
    w.outside(-3);
    w.drive();
    w.step(3);
    w.plan.halt(w.now, true);
    assert.deepStrictEqual(w.step(3600), [], 'nothing, not even the step down');
    w.plan.heatNow(w.now, w.s, w.cfg);
    assert.deepStrictEqual(w.step(5), []);
    has(w, /Heat now: Stop all is on/);
    w.plan.halt(w.now, false);
    w.plan.heatNow(w.now, w.s, w.cfg);
    assert.deepStrictEqual(w.step(2).length, 0, 'the seat is still at level 2 and the wheel on: left as they are');
});

test('never more than MAX_WRITES requests a drive, never two to one channel within 3 s', () => {
    const w = F.world({ settings: { passenger: '2' } });
    w.takes = false;
    w.outside(-3);
    w.drive();
    for (let i = 0; i < 40; i++) { w.step(10); w.plan.heatNow(w.now, w.s, w.cfg); }
    assert.ok(w.sent.length <= H.MAX_WRITES, w.sent.length + ' requests');
    const by = {};
    let last = {};
    const v = F.world();
    v.takes = false;
    v.outside(-3);
    v.drive();
    for (let i = 0; i < 200; i++) {
        const r = v.step(1, 250);
        r.forEach((q) => { const k = q.kind === 'wheel' ? 'SW' : q.side; if (last[k]) assert.ok(v.now - last[k] >= H.GAP_MS, k); last[k] = v.now; by[k] = (by[k] || 0) + 1; });
    }
    assert.ok(by.DR <= H.TRIES && by.SW <= H.TRIES, JSON.stringify(by));
});

test('the view: what the car says, Teplo\'s part with its minutes left, the last notes', () => {
    const w = F.world();
    w.outside(-3);
    w.drive();
    w.step(3);
    w.step(60);
    const v = w.plan.view(w.now, w.s);
    assert.strictEqual(v.outside, -3);
    const dr = v.channels[0], sw = v.channels[2];
    assert.strictEqual(dr.status, 2);
    assert.ok(dr.teplo.ok && dr.teplo.left > 8 * 60000 && dr.teplo.left <= 9 * 60000, String(dr.teplo.left));
    assert.strictEqual(sw.status, true);
    assert.strictEqual(v.channels[1].teplo, null);
    assert.ok(v.notes.length >= 3 && v.notes.length <= 6);
});

const TIMEOUT = 'method call set:operationStratificationSeatHeating() with session 2694(0xa86) timed out after 5000ms';

test('a request on its way: no second one behind it, Heat now leaves it, the car\'s silence ends it (the car, Dec 2026)', () => {
    // 0.2.0 on the car: the kit sends one call at a time and the seats' writes got no answer (5 s each); the passenger
    // seat's write waited behind the driver's, and the plan asked for it again 6 s after it was queued
    const w = F.world({ settings: { auto: false, driver: '1', passenger: '1', wheel: false } });
    w.drive(); w.step(1);
    w.answers = false;
    w.plan.heatNow(w.now, w.s, w.cfg);
    assert.deepStrictEqual(w.step(1), [seat('DR', 1), seat('PS', 1)]);
    assert.deepStrictEqual(w.step(12), [], 'no second request while both are on their way');
    assert.strictEqual(w.plan.view(w.now, w.s).channels[1].teplo.flying, true);
    w.plan.heatNow(w.now, w.s, w.cfg);
    assert.deepStrictEqual(w.step(1), [], 'Heat now again: nothing sent twice');
    has(w, /^passenger seat: asked already, waiting for the car$/);
    w.fail(TIMEOUT);
    w.fail(TIMEOUT.replace('2694(0xa86)', '2698(0xa8a)'));
    assert.deepStrictEqual(w.step(20), [], 'no answer: left alone');
    has(w, /^driver seat: the car did not answer \(method call set:operationStratificationSeatHeating\(\) with session 2694\(0xa86\) timed out after 5000ms\); left alone$/);
    const ch = w.plan.view(w.now, w.s).channels;
    assert.deepStrictEqual([ch[0].teplo.end, ch[1].teplo.end], ['noanswer', 'noanswer']);
    assert.strictEqual(w.sent.length, 2, 'two requests in all');
});

test('the time for the car to show a request runs from its answer; neither an answer nor an error in 30 s: left', () => {
    const w = F.world({ settings: { auto: false, driver: '2', passenger: 'off', wheel: false } });
    w.drive(); w.step(1);
    w.answers = false; w.takes = false;
    w.plan.heatNow(w.now, w.s, w.cfg);
    assert.deepStrictEqual(w.step(1), [seat('DR', 2)]);
    w.step(9);                                                  // queued behind other calls
    w.answer();
    assert.deepStrictEqual(w.step(5), [], 'within ' + H.SETTLE_MS + ' ms of the answer: not asked again');
    assert.deepStrictEqual(w.step(1), [seat('DR', 2)], 'not shown ' + H.SETTLE_MS + ' ms after the answer: asked once more');
    assert.deepStrictEqual(w.step(H.FLY_MS / 1000 - 1), [], 'on its way');
    assert.deepStrictEqual(w.step(2), []);
    has(w, /^driver seat: no answer and no error in 30 s; left alone$/);
    assert.strictEqual(w.plan.view(w.now, w.s).channels[0].teplo.end, 'noanswer');
});

test('a failure ends only its own request; the car showing it anyway wins over the error', () => {
    const w = F.world({ settings: { auto: false, driver: '2', passenger: 'off', wheel: false } });
    w.drive(); w.step(1);
    w.answers = false; w.takes = false;
    w.plan.heatNow(w.now, w.s, w.cfg);
    w.step(1);
    w.plan.failed(w.now, 'DR', TIMEOUT, 999);
    has(w, /^driver seat: an earlier request: the car did not answer/);
    assert.strictEqual(w.plan.view(w.now, w.s).channels[0].teplo.done, false, 'not this request\'s failure');
    w.s.seats.DR = 2;
    w.step(1);
    w.fail(TIMEOUT);
    has(w, /^driver seat: the car did not answer \(.*\), but the car shows level 2$/);
    const p = w.plan.view(w.now, w.s).channels[0].teplo;
    assert.ok(p.ok && !p.done && !p.flying, JSON.stringify(p));
    w.plan.failed(w.now, 'DR', 'no climate service (interface not found)');
    has(w, /^driver seat: an earlier request: not sent \(no climate service/);
});

module.exports = () => run('heat');
if (require.main === module) module.exports().then((f) => process.exit(f ? 1 : 0));
