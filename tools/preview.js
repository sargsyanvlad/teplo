'use strict';
// preview.js: draws Teplo's page in a few states into preview/*.png with the kit's canvas (bench only; preview/ is
// not committed). Run: node tools/preview.js
const fs = require('fs');
const path = require('path');
const { Canvas } = require('../kit/runtime/canvas.js');
const themes = require('../kit/runtime/themes.js');
const F = require('../test/fakes');
const Page = require('../apps/teplo/page');

const out = path.join(__dirname, '..', 'preview');
if (!fs.existsSync(out)) fs.mkdirSync(out);
const t = themes.theme('m_tricolour');
function shot(name, w) {
    const v = Object.assign(w.plan.view(w.now, w.s), { cfg: w.cfg, version: '0.1.0' });
    const cv = new Canvas(1600, 520).clear(t.bg);
    Page.draw(cv, t, v, { heat() {}, stop() {} }, w.now);
    fs.writeFileSync(path.join(out, name + '.png'), cv.png());
    console.log(path.join(out, name + '.png'));
}
const cold = F.world({ settings: { passenger: '1' } });
cold.outside(-6.5); cold.drive(); cold.step(3); cold.step(130);
shot('cold_start', cold);
const warm = F.world();
warm.outside(9); warm.drive(); warm.step(10);
shot('not_cold', warm);
const off = F.world({ settings: { auto: false } });
off.outside(-2); off.drive(); off.step(5);
shot('auto_off', off);
const hand = F.world();
hand.outside(-3); hand.drive(); hand.step(3); hand.s.seats.DR = 3; hand.step(2);
shot('by_hand', hand);

// the Log page: a sample log in the kit's format (what a first cold start would write), its lines and its QR codes
const os = require('os');
const LogView = require('../apps/teplo/logview');
const QR = require('../apps/teplo/qrphone');
const C = require('../apps/teplo/car');
let clock = Date.parse('2026-12-12T06:39:58Z');
const line = (lvl, msg, dt) => { clock += (dt || 0) * 1000; return new Date(clock).toISOString() + ' ' + lvl + ' ' + msg; };
const sample = [
    line('INFO', 'Teplo 0.2.0 started: head unit up 41 s, automatic heating on, last switch-off 2026-12-11T18:02:11.000Z'),
    line('INFO', 'watch VehicleCondition: ok'), line('INFO', 'watch EnvironmentalInformation: ok'), line('INFO', 'watch Climate: ok'),
    line('WARN', 'watch SteeringWheelClimate: interface not found'), line('INFO', 'watch Climate2: ok'),
    line('INFO', 'raw VehicleCondition: {"statusConditionVehicle":"FAHREN"}', 1),
    line('INFO', 'raw ExteriorTemperature: {"temperatureExterior":67}'),
    line('INFO', 'raw statusSeatHeatingDR: {"statusSeatHeaterDR":0}'), line('INFO', 'raw statusSeatHeatingPS: {"statusSeatHeaterPS":0}'),
    line('INFO', 'loop MAIN 2 fps'),
    line('INFO', 'plan: a new drive: the car is ready after a switch-off', 2), line('INFO', 'plan: a cold start: -6.5 °C outside'),
    line('INFO', 'request: driver seat STUFE_2'), line('INFO', 'request driver seat STUFE_2: taken by the climate service'),
    line('INFO', 'request: steering wheel on'), line('WARN', 'request steering wheel on failed: no steering wheel service (interface not found)'),
    line('INFO', 'plan: steering wheel: not sent (no steering wheel service (interface not found)); left alone'),
    line('INFO', 'plan: driver seat: level 2 for 10 min'), line('INFO', 'raw statusSeatHeatingDR: {"statusSeatHeaterDR":2}', 1),
].join('\n') + '\n';
const tmpLog = path.join(os.tmpdir(), 'teplo-preview.log');
fs.writeFileSync(tmpLog, sample);
const subs = { [C.IF.COND]: 'ok', [C.IF.ENV]: 'ok', [C.IF.CLIMA]: 'ok', [C.IF.WHEEL]: 'interface not found', [C.IF.CLIMA2]: 'ok' };
const raw = { VehicleCondition: ['{"statusConditionVehicle":"FAHREN"}'], ExteriorTemperature: ['{"temperatureExterior":67}'],
    statusSeatHeatingDR: ['{"statusSeatHeaterDR":0}', '{"statusSeatHeaterDR":2}'], statusSeatHeatingPS: ['{"statusSeatHeaterPS":0}'] };
const d = { entries: LogView.parse(sample), links: Object.keys(C.IF).map((k) => [C.IF[k].split('.').pop(), subs[C.IF[k]]]), raw: raw, now: clock };
const lp = LogView.controller({ qrPages: (size) => QR.build(tmpLog, size, 'teplo 0.2.0'), qrEncode: QR.encode });
function shotLog(name) {
    const cv = new Canvas(1600, 520).clear(t.bg);
    lp.draw(cv, t, d);
    fs.writeFileSync(path.join(out, name + '.png'), cv.png());
    console.log(path.join(out, name + '.png'));
}
shotLog('log_key');
lp.actions.filter('all'); shotLog('log_all');
lp.actions.qr(); shotLog('log_qr');
fs.unlinkSync(tmpLog);
