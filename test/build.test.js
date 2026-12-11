'use strict';
// The kit's own build (build.py, as the Store runs it on the head unit) in a throwaway copy with a stub SDK, the built
// manifest, and the built app run in the kit's stub head unit: it starts in the background, draws its page, and its
// buttons send nothing without a car.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const { test, run } = require('./harness');
const F = require('./fakes');

const APPJSON = JSON.parse(fs.readFileSync(path.join(F.APP, 'app.json'), 'utf8'));
let tmp = null, stage = null;

test('build.py builds the app from a copy of the repository (bench stub SDK)', () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'teplo-build-'));
    const out = cp.execFileSync('sh', [path.join(F.ROOT, 'tools/bench_build.sh'), path.join(tmp, 'b')], { encoding: 'utf8' });
    assert.ok(out.indexOf('teplo ' + APPJSON.version + ':') >= 0, out);
    stage = path.join(tmp, 'b', 'dist', 'teplo');
    const js = fs.readdirSync(path.join(stage, 'source/javascript'));
    ['app.js', 'car.js', 'heat.js', 'journal.js', 'page.js', 'kit'].forEach((f) => assert.ok(js.indexOf(f) >= 0, 'missing ' + f));
});

test('the built manifest: the reads, the one setter, the one method; autostart', () => {
    const m = JSON.parse(fs.readFileSync(path.join(stage, 'source/manifest.json'), 'utf8')).proxies;
    assert.deepStrictEqual(m['de.bmw.infotainment.climate.Climate'].attributes,
        { statusSeatHeatingDR: 'rs', statusSeatHeatingPS: 'rs', operationStratificationSeatHeating: 'w' });
    assert.deepStrictEqual(m['de.bmw.body.steeringwheelcomfort.SteeringWheelClimate'].methods, ['requestHeating']);
    assert.deepStrictEqual(m['de.bmw.infrastructure.EnvironmentalInformation'].attributes, { ExteriorTemperature: 'rs' });
    assert.deepStrictEqual(m['de.bmw.infrastructure.VehicleCondition'].attributes, { VehicleCondition: 's' });
    assert.ok(!m['com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu'], 'no diagnostic transport');
    // of the car's own interfaces (not the SDK's), only those two may change anything
    const mine = ['de.bmw.infrastructure.', 'de.bmw.infotainment.climate.', 'de.bmw.body.'];
    Object.keys(m).filter((i) => mine.some((p) => i.indexOf(p) === 0)).forEach((i) => {
        const a = m[i].attributes || {};
        Object.keys(a).forEach((k) => { if (/w/.test(a[k])) assert.strictEqual(i + '.' + k, 'de.bmw.infotainment.climate.Climate.operationStratificationSeatHeating'); });
        (m[i].methods || []).forEach((x) => assert.strictEqual(i + '.' + x, 'de.bmw.body.steeringwheelcomfort.SteeringWheelClimate.requestHeating'));
    });
    const pkg = JSON.parse(fs.readFileSync(path.join(stage, 'source/package.json'), 'utf8'));
    assert.strictEqual(pkg.mguAppStartType, 'autostart', 'it has to see the car start');
});

test('the built app in the stub head unit: draws its page; Heat now without a car sends nothing and says why; Log opens its log', async () => {
    const { headUnit } = require(path.join(tmp, 'b', 'kit/tools/hu-stub.js'));
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'teplo-data-'));
    const log = F.log();
    let frames = 0;
    const hu = headUnit(stage, { live: true, dataDir, log: log, image: () => { frames++; return Promise.resolve(); } });
    hu.start();
    const wait = async (fn, ms, what) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('timed out: ' + what + '\n' + log.lines.slice(-20).join('\n')); await new Promise((r) => setTimeout(r, 50)); } };
    await wait(() => frames > 0, 8000, 'a first frame');
    hu.ui.comp('BTN_HEAT').emit('action', {});
    await wait(() => log.has(/Heat now: the car is not on/), 3000, 'Heat now refused');
    assert.ok(!log.has(/request: /), 'nothing sent');
    const before = frames;
    hu.ui.comp('BTN_LOG').emit('action', {});
    await wait(() => log.has(/log page opened/) && frames > before + 1, 4000, 'the Log page drawn');
    const errs = log.lines.filter((l) => /first render: |loop MAIN .*Error|TypeError|ReferenceError/.test(l));
    assert.deepStrictEqual(errs, [], 'no drawing error');
});

module.exports = () => run('build').then((f) => { if (tmp) try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* left */ } return f; });
if (require.main === module) module.exports().then((f) => process.exit(f ? 1 : 0));
