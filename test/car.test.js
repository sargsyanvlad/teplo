'use strict';
// car.js: what Teplo reads from the car (decoders, the watches) and the only two requests it may send (the gate).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { test, run } = require('./harness');
const F = require('./fakes');
const C = require(path.join(F.APP, 'car'));

test('the decoders: vehicle state, outside temperature, seat levels, the wheel; anything odd is "not known"', () => {
    assert.strictEqual(C.condOf({ statusConditionVehicle: 'FAHREN' }), 10);
    assert.strictEqual(C.condOf({ statusConditionVehicle: 5 }), 5);
    assert.strictEqual(C.condOf({ x: { statusConditionVehicle: 'WOHNEN' } }), 5, 'in a struct');
    assert.strictEqual(C.condOf({ statusConditionVehicle: 'SOMETHING' }), undefined);
    assert.strictEqual(C.condOf({ statusConditionVehicle: 15 }), undefined);
    assert.strictEqual(C.outsideOf({ temperatureExterior: 74 }), -3);
    assert.strictEqual(C.outsideOf({ temperatureExterior: 95 }), 7.5);
    assert.strictEqual(C.outsideOf({ temperatureExterior: 255 }), null, 'invalid');
    assert.strictEqual(C.outsideOf({ temperatureExterior: 250 }), null, 'implausible (85 °C)');
    assert.strictEqual(C.outsideOf({}), null);
    assert.strictEqual(C.seatOf({ statusSeatHeaterDR: 2 }, 'DR'), 2);
    assert.strictEqual(C.seatOf([{ statusSeatHeaterPS: 'STUFE_3' }], 'PS'), 3, 'a list, an enum name');
    assert.strictEqual(C.seatOf({ statusSeatHeaterDR: 15 }, 'DR'), null, 'invalid');
    assert.strictEqual(C.seatOf({ statusSeatHeaterPS: 1 }, 'DR'), null, 'the other seat');
    assert.deepStrictEqual(C.wheelOf({ heating: true, functionalityCoded: true }), { on: true, coded: true });
    assert.deepStrictEqual(C.wheelOf({ heating: 0 }), { on: false, coded: null });
    assert.deepStrictEqual(C.wheelOf({ heating: 'x', functionalityCoded: false }), { on: null, coded: false });
});

test('the gate: a front seat 0..3 and the wheel on / off, in exactly those shapes; nothing else', () => {
    [{ kind: 'seat', side: 'DR', level: 0 }, { kind: 'seat', side: 'PS', level: 3 }, { kind: 'wheel', on: true }, { kind: 'wheel', on: false }]
        .forEach((r) => assert.ok(C.permitted(r), JSON.stringify(r)));
    [null, [], 'seat', { kind: 'seat', side: 'DR', level: 4 }, { kind: 'seat', side: 'DR', level: -1 }, { kind: 'seat', side: 'DR', level: 1.5 },
        { kind: 'seat', side: 'DRR', level: 1 }, { kind: 'seat', side: 'DR', level: '2' }, { kind: 'seat', side: 'DR', level: 1, vent: 1 },
        { kind: 'wheel', on: 1 }, { kind: 'wheel', on: true, level: 3 }, { kind: 'vent', side: 'DR', level: 1 }, { kind: 'climate', temp: 22 }]
        .forEach((r) => assert.ok(!C.permitted(r), JSON.stringify(r)));
});

test('the seat request: that seat\'s stage only, every other part no action (ventilation, rear, neck heaters)', () => {
    const v = C.seatValue('PS', 2);
    assert.strictEqual(v.oPFunctionStageSeatHeaterAICPassenger, 'STUFE_2');
    Object.keys(v).forEach((k) => {
        if (k === 'oPFunctionStageSeatHeaterAICPassenger') return;
        if (/^oPStratification/.test(k)) return assert.strictEqual(v[k], 31, k + ': the distribution unchanged (31; 0.2.0 sent 255 and got no answer)');
        assert.strictEqual(v[k], 'KEINE_AKTION', k);
    });
    assert.strictEqual(Object.keys(v).length, 17);
    assert.strictEqual(C.seatValue('DR', 0).oPFunctionStageSeatHeaterAICDriver, 'STUFE_0');
    assert.deepStrictEqual(C.wheelValue(false), { requestor: [0, 0, 0, 0, 0], heating: false });
});

test('the car link: watches what Teplo reads (polls what may not be notified), takes the values, sends only through the gate', async () => {
    const sig = F.signals(), log = F.log();
    let now = 5000;
    const car = await new C.Car({ signals: sig, log: log, now: () => now }).watch();
    assert.deepStrictEqual(sig.watched.slice().sort(), Object.keys(C.IF).map((k) => C.IF[k]).sort());
    assert.strictEqual(sig.opts[C.IF.ENV].pollMs, 60000);
    assert.strictEqual(sig.opts[C.IF.CLIMA].pollMs, 5000);
    sig.push(C.IF.COND, 'VehicleCondition', { statusConditionVehicle: 'FAHREN' });
    sig.push(C.IF.ENV, 'ExteriorTemperature', { temperatureExterior: 70 });
    sig.push(C.IF.CLIMA, 'statusSeatHeatingDR', { statusSeatHeaterDR: 1 });
    sig.push(C.IF.WHEEL, 'heatingState', { heating: false, functionalityCoded: true });
    sig.push(C.IF.CLIMA2, 'statusTemperatureInside', { temperatureInside: 97 });
    const s = car.snapshot();
    assert.deepStrictEqual(s, { cond: 10, condAt: 5000, outside: { c: -5, at: 5000 }, cabinRaw: 97, seats: { DR: 1, PS: null }, wheel: { on: false, coded: true } });
    assert.ok(log.has(/raw ExteriorTemperature: \{"temperatureExterior":70\}/), 'raw values logged');
    assert.strictEqual(await car.send({ kind: 'seat', side: 'DR', level: 3 }), 'taken by the climate service');
    // the car's requestHeating answers with nothing (Dec 11 2026: 0.2.0 threw on it and called the wheel not sent)
    assert.strictEqual(await car.send({ kind: 'wheel', on: true }), 'answered (nothing returned)');
    assert.deepStrictEqual(sig.sets.map((x) => [x.iface, x.field, x.value.oPFunctionStageSeatHeaterAICDriver]), [[C.IF.CLIMA, 'operationStratificationSeatHeating', 'STUFE_3']]);
    assert.deepStrictEqual(sig.calls, [{ iface: C.IF.WHEEL, method: 'requestHeating', params: { requestor: [0, 0, 0, 0, 0], heating: true } }]);
    await assert.rejects(car.send({ kind: 'seat', side: 'DR', level: 9 }), /not permitted/);
    await assert.rejects(car.send({ kind: 'climate', temp: 30 }), /not permitted/);
    assert.strictEqual(sig.sets.length + sig.calls.length, 2, 'the refused ones sent nothing');
    // a unit without the climate service: the seat request is refused with why, the rest goes on
    const none = await new C.Car({ signals: F.signals({ missing: [C.IF.CLIMA] }), log: F.log() }).watch();
    await assert.rejects(none.send({ kind: 'seat', side: 'DR', level: 1 }), /no climate service/);
    const some = await new C.Car({ signals: F.signals({ answer: { result: 'OK' } }), log: F.log() }).watch();
    assert.strictEqual(await some.send({ kind: 'wheel', on: false }), 'answered {"result":"OK"}', 'an answer with data is kept for the log');
});

test('in the source: car.js is the only file that writes or calls, and only the field and the method it names', () => {
    const files = fs.readdirSync(F.APP).filter((f) => /\.js$/.test(f));
    files.forEach((f) => {
        const src = fs.readFileSync(path.join(F.APP, f), 'utf8');
        if (f === 'car.js') return;
        assert.ok(!/sig\.(set|call|proxy)\(|signals\.(set|call|proxy)\(|setValue|callMethod/.test(src), f + ' sends to the car');
    });
    const car = fs.readFileSync(path.join(F.APP, 'car.js'), 'utf8');
    assert.deepStrictEqual(car.match(/this\.sig\.(set|call|proxy)\([^,]+, [A-Z_]+/g), ['this.sig.set(p, SEAT_FIELD', 'this.sig.call(p, WHEEL_METHOD']);
    assert.ok(!/Tasu|sendTasuRequest|kit\/diag|readonly-diag/.test(files.map((f) => fs.readFileSync(path.join(F.APP, f), 'utf8')).join('\n')), 'no diagnostics');
});

test('the manifest: the one writable field, the one method; every service but the vehicle state optional', () => {
    const app = JSON.parse(fs.readFileSync(path.join(F.APP, 'app.json'), 'utf8'));
    const w = [], m = [];
    Object.keys(app.signals).forEach((i) => {
        const f = app.signals[i];
        Object.keys(f).forEach((k) => { if (k[0] !== '_' && /w/.test(f[k])) w.push(i + '.' + k); });
        (f._methods || []).forEach((x) => m.push(i + '.' + x));
        if (i !== C.IF.COND) assert.ok(f._optional, i + ' optional');
    });
    assert.deepStrictEqual(w, [C.IF.CLIMA + '.operationStratificationSeatHeating']);
    assert.deepStrictEqual(m, [C.IF.WHEEL + '.requestHeating']);
    assert.ok(!app.signals['com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu'], 'no diagnostic transport');
    assert.strictEqual(app.autostart, true, 'it has to see the car start');
    const auto = app.settings.filter((s) => s.key === 'auto')[0];
    assert.strictEqual(auto.default, false, 'off until the owner turns it on');
});

module.exports = () => run('car');
if (require.main === module) module.exports().then((f) => process.exit(f ? 1 : 0));
