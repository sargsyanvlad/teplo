'use strict';
// Releases. mgu Store offers every new commit on main as an update and installs one only under a new version (the
// owner's other apps learnt it from the Store's own screen: a commit under the installed version shows as
// "<version> -> <commit>" and cannot be installed). So every merge to main raises the version, the same in
// apps/teplo/app.json and mgu-repo.json, and STATUS.md and the test plan name it (CLAUDE.md, "Releases").
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { test, run } = require('./harness');
const F = require('./fakes');

const read = (f) => fs.readFileSync(path.join(F.ROOT, f), 'utf8');
const APPJSON = JSON.parse(read('apps/teplo/app.json'));
const REPO = JSON.parse(read('mgu-repo.json'));
const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;
/** a is a higher x.y.z than b */
function newer(a, b) {
    const x = SEMVER.exec(a), y = SEMVER.exec(b);
    if (!x || !y) return false;
    for (let i = 1; i <= 3; i++) if (+x[i] !== +y[i]) return +x[i] > +y[i];
    return false;
}

test('the version is x.y.z and the same in apps/teplo/app.json and mgu-repo.json', () => {
    assert.ok(SEMVER.test(APPJSON.version), 'app.json version ' + APPJSON.version);
    const app = (REPO.components || []).filter((c) => c.id === 'teplo')[0];
    assert.ok(app, 'mgu-repo.json has the teplo component');
    assert.strictEqual(app.version, APPJSON.version, 'mgu-repo.json\'s teplo version');
    assert.ok(newer('0.1.1', '0.1.0') && newer('0.10.0', '0.9.9') && !newer('0.1.0', '0.1.0'), 'the comparison');
});

test('STATUS.md starts with this version, and the test plan names it in its title', () => {
    const first = /^## (\S+)/m.exec(read('STATUS.md'));
    assert.ok(first, 'a version heading in STATUS.md');
    assert.strictEqual(first[1], APPJSON.version, 'the newest STATUS.md entry is this version');
    assert.ok(read('docs/TEST_PLAN.ru.md').split('\n')[0].indexOf('Teplo ' + APPJSON.version + ')') >= 0, 'docs/TEST_PLAN.ru.md\'s title');
});

test('a branch that changes anything against origin/main has a higher version than main', () => {
    const git = (args) => cp.execFileSync('git', args, { cwd: F.ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    let base = '';
    try { base = git(['rev-parse', '--verify', '-q', 'origin/main']).trim(); } catch (e) { base = ''; }
    if (!base) { console.log('       (no git or no origin/main here: skipped)'); return; }
    const changed = git(['diff', '--name-only', base, '--']).split('\n').filter(Boolean);
    if (!changed.length) return;
    const was = JSON.parse(git(['show', base + ':apps/teplo/app.json'])).version;
    assert.ok(newer(APPJSON.version, was), changed.length + ' file(s) differ from main but the version is ' + APPJSON.version + ', main has ' + was +
        ': raise it in apps/teplo/app.json and mgu-repo.json (mgu Store cannot install a new commit under the same version)');
});

module.exports = () => run('release');
if (require.main === module) module.exports().then((f) => process.exit(f ? 1 : 0));
