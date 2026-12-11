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
