'use strict';
/**
 * journal.js - what Teplo keeps between starts of the head unit: when the car was last seen switching off (offAt),
 * so a short stop is known even after the head unit slept. One small JSON file in the app's data folder, written
 * whole through a temporary file and a rename, so a power cut leaves the old one or the new one, never half.
 */
const fs = require('fs');
const path = require('path');

class Journal {
    constructor(dir, log) {
        this.file = path.join(dir, 'teplo-state.json');
        this.log = log;
        this.v = {};
        try { this.v = JSON.parse(fs.readFileSync(this.file, 'utf8')) || {}; } catch (e) { /* the first start */ }
        if (typeof this.v !== 'object' || Array.isArray(this.v)) this.v = {};
    }
    get(key) { return this.v[key]; }
    set(key, value) {
        this.v[key] = value;
        const tmp = this.file + '.tmp';
        try {
            fs.writeFileSync(tmp, JSON.stringify(this.v));
            fs.renameSync(tmp, this.file);
        } catch (e) { if (this.log) this.log.warn('journal: ' + (e && e.message || e)); }
    }
}

module.exports = { Journal };
