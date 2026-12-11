'use strict';
// make_icon.js: draws apps/teplo/icon.png (140 x 140, transparent corners) with the kit's own canvas: a seat with
// three warm heat lines rising over it. Run: node tools/make_icon.js
const fs = require('fs');
const path = require('path');
const { Canvas, withAlpha } = require('../kit/runtime/canvas.js');

const S = 140, cv = new Canvas(S, S);
cv.clear([0, 0, 0, 0]);
cv.roundRect(4, 4, S - 8, S - 8, 30, '#0b1018');
cv.roundRect(4, 4, S - 8, (S - 8) / 2, 30, '#ffffff08');
// warmth behind the seat
for (let i = 5; i >= 1; i--) cv.circle(70, 92, 8 + i * 7, withAlpha('#ff7a1a', 0.05 * (6 - i)));
// three heat lines
[46, 70, 94].forEach((x) => {
    const pts = [];
    for (let j = 0; j <= 12; j++) pts.push([x + Math.sin(j / 12 * Math.PI * 2) * 6, 20 + j * 3.4]);
    cv.polyline(pts, 6, '#ff7a1a');
});
// the seat: its back and its cushion
cv.roundRect(40, 66, 18, 52, 8, '#eef2f7');
cv.roundRect(40, 104, 62, 16, 8, '#eef2f7');
const out = path.join(__dirname, '..', 'apps', 'teplo', 'icon.png');
fs.writeFileSync(out, cv.png());
console.log(out);
