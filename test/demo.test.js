'use strict';
// The web demo (docs/demo/index.html) runs the app's own plan, gate and page, inlined by tools/make_demo.js: it must
// be rebuilt whenever they, app.json's settings or the template change, and its script must parse.
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const { test, run } = require('./harness');
const D = require('../tools/make_demo');

test('docs/demo/index.html is what tools/make_demo.js builds now (run it after changing the app or the template)', () => {
    assert.ok(fs.existsSync(D.OUT), 'docs/demo/index.html is missing');
    assert.ok(fs.readFileSync(D.OUT, 'utf8') === D.build(), 'docs/demo/index.html is stale: node tools/make_demo.js');
});

test('the demo\'s script parses, inlines heat.js, car.js, page.js and logview.js unchanged, and carries every setting', () => {
    const html = D.build();
    const js = html.split('<script>')[1].split('</script>')[0];
    new vm.Script(js);                                                   // throws on a syntax error
    ['heat.js', 'car.js', 'page.js', 'logview.js'].forEach((f) => {
        const src = fs.readFileSync(require('path').join(__dirname, '..', 'apps', 'teplo', f), 'utf8');
        assert.ok(js.indexOf(src) >= 0, f + ' is not in the demo as it is');
    });
    const app = JSON.parse(fs.readFileSync(require('path').join(__dirname, '..', 'apps', 'teplo', 'app.json'), 'utf8'));
    app.settings.forEach((s) => assert.ok(js.indexOf(JSON.stringify(s.label)) >= 0, 'setting ' + s.key));
    assert.ok(html.indexOf('Teplo ' + app.version) >= 0, 'the version on the page');
});

test('the fragment drops only the document skeleton', () => {
    const f = D.fragment(D.build());
    assert.ok(!/<!DOCTYPE|<html|<head>|<body>|<meta charset/.test(f), 'skeleton left');
    assert.ok(f.indexOf('<title>Teplo demo</title>') >= 0 && f.indexOf('<script>') >= 0 && f.indexOf('<style>') >= 0);
});

module.exports = () => run('demo');
if (require.main === module) module.exports().then((f) => process.exit(f ? 1 : 0));
