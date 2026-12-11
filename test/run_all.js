'use strict';
// Every test file in its own process, in order; exit 1 on any failure.
const cp = require('child_process');
const path = require('path');
const files = ['syntax.test.js', 'release.test.js', 'heat.test.js', 'car.test.js', 'logview.test.js', 'demo.test.js', 'build.test.js'];
let failed = 0;
files.forEach((f) => {
    console.log('== ' + f);
    const r = cp.spawnSync(process.execPath, [path.join(__dirname, f)], { stdio: 'inherit', timeout: 180000, env: process.env });
    if (r.status !== 0) { failed++; console.log('   ' + f + ' failed (' + (r.status === null ? 'timed out' : 'exit ' + r.status) + ')'); }
});
console.log(failed ? failed + ' test file(s) failed' : 'all test files passed');
process.exit(failed ? 1 : 0);
