#!/usr/bin/env node
'use strict';
// make_demo.js: builds docs/demo/index.html, Teplo in a browser, from tools/demo_template.html with the app's own plan
// (apps/teplo/heat.js), the car link (car.js: the page uses only its gate and the requests' values, permitted(),
// seatValue(), wheelValue(), describe()), page (page.js) and log page (logview.js), unchanged, plus app.json's settings and buttons and the
// kit theme's colours. The page runs them beside a simulated car: no server, no car.
//
//   node tools/make_demo.js                    writes docs/demo/index.html
//   node tools/make_demo.js --check            exit 1 when docs/demo/index.html is not what it would write
//   node tools/make_demo.js --fragment <out>   the page without <!DOCTYPE>, <html>, <head>, <body> and the charset and
//                                              viewport tags, for a host that adds the document's skeleton itself
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'demo', 'index.html');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const MODULES = [['./heat', 'apps/teplo/heat.js'], ['./car', 'apps/teplo/car.js'], ['./page', 'apps/teplo/page.js'], ['./logview', 'apps/teplo/logview.js']];

function build() {
    const app = JSON.parse(read('apps/teplo/app.json'));
    const theme = require('../kit/runtime/themes.js').theme('m_tricolour');
    const known = MODULES.map((m) => m[0]);
    const mods = MODULES.map((m) => {
        const src = read(m[1]);
        const reqs = (src.match(/require\(\s*'[^']*'\s*\)/g) || []).map((r) => r.replace(/require\(\s*'|'\s*\)/g, ''));
        reqs.forEach((r) => { if (known.indexOf(r) < 0) throw new Error(m[1] + ' requires ' + r + ': the demo cannot load it'); });
        return '// ---- ' + m[1] + ' (unchanged) ----\ndef(' + JSON.stringify(m[0]) + ', function (module, exports, require) {\n' + src + '\n});';
    }).join('\n');
    const screen = app.screens.filter((s) => s.name === 'MAIN')[0];
    const data = { version: app.version, settings: app.settings, buttons: screen.buttons };
    const html = read('tools/demo_template.html')
        .replace('/*@APP@*/null', () => JSON.stringify(data))
        .replace('/*@THEME@*/null', () => JSON.stringify({ bg: theme.bg, text: theme.text, dim: theme.dim }))
        .replace('/*@MODULES@*/', () => mods)
        .replace(/@VERSION@/g, () => app.version);
    if (/\/\*@[A-Z]+@\*\/|@VERSION@/.test(html)) throw new Error('a placeholder is left in the demo');
    return html;
}

function fragment(html) {
    return html.split('\n').filter((l) => !/^<!DOCTYPE html>$|^<html[ >]|^<\/?head>$|^<\/?body>$|^<\/html>$|^<meta charset=|^<meta name="viewport"/.test(l)).join('\n');
}

if (require.main === module) {
    const args = process.argv.slice(2);
    const html = build();
    if (args[0] === '--check') {
        const ok = fs.existsSync(OUT) && fs.readFileSync(OUT, 'utf8') === html;
        console.log(ok ? 'docs/demo/index.html is up to date' : 'docs/demo/index.html is stale: run node tools/make_demo.js');
        process.exit(ok ? 0 : 1);
    } else if (args[0] === '--fragment') {
        fs.writeFileSync(path.resolve(args[1]), fragment(html));
        console.log(path.resolve(args[1]));
    } else {
        if (!fs.existsSync(path.dirname(OUT))) fs.mkdirSync(path.dirname(OUT), { recursive: true });
        fs.writeFileSync(OUT, html);
        console.log(OUT + ' (' + Math.round(html.length / 1024) + ' KiB)');
    }
}
module.exports = { build, fragment, OUT };
