'use strict';
// Stand-ins for the car: a fake kit signals module (watch / set / call) whose values the tests push, a simulated car
// for the plan (its status follows what it is asked, unless told not to), a quiet log.
const path = require('path');
const ROOT = path.join(__dirname, '..');
const APP = path.join(ROOT, 'apps', 'teplo');
const H = require(path.join(APP, 'heat'));

function log() {
    const lines = [];
    const f = (lvl) => (...a) => lines.push(lvl + ' ' + a.join(' '));
    return { lines, info: f('I'), warn: f('W'), error: f('E'), debug: f('D'), has: (re) => lines.some((l) => re.test(l)) };
}

/** The kit's signals module as the car would answer it: o.missing: interfaces that are not there. */
function signals(o) {
    const opt = o || {}, s = { handlers: {}, opts: {}, sets: [], calls: [], watched: [] };
    s.watch = (iface, instance, handlers, lg, wopts) => {
        s.watched.push(iface);
        if ((opt.missing || []).indexOf(iface) >= 0) return Promise.resolve({ iface, available: false, proxy: null, error: 'no SOME/IP config for ' + iface });
        s.handlers[iface] = handlers;
        s.opts[iface] = wopts || null;
        return Promise.resolve({ iface, available: true, proxy: { iface: iface }, error: null });
    };
    s.set = (p, field, value) => { s.sets.push({ iface: p.iface, field, value }); return opt.setFails ? Promise.reject(new Error(opt.setFails)) : Promise.resolve(); };
    s.call = (p, method, params) => { s.calls.push({ iface: p.iface, method, params }); return Promise.resolve(opt.answer); };   // the car's requestHeating returns nothing (Dec 11 2026)
    /** The car sends iface.field = value. */
    s.push = (iface, field, value) => s.handlers[iface][field](value);
    return s;
}

/**
 * The plan in a simulated car. w.s is the snapshot; w.step(n, dt) moves the clock and steps the plan n times, the car
 * answering each request at once (w.answers false: it never answers; w.fails = 'why': each request fails so) and taking
 * it into its status (w.takes false: it does not; w.blind: it sends no status at all).
 */
function world(o) {
    const x = o || {};
    const w = { now: 1e12, takes: true, blind: false, answers: true, fails: '', sent: [], flying: [] };
    w.s = { cond: undefined, outside: null, seats: { DR: 0, PS: 0 }, wheel: { on: false, coded: true } };
    w.plan = new H.Plan({ uptimeS: x.uptimeS === undefined ? 3600 : x.uptimeS, offAt: x.offAt || 0 });
    w.cfg = H.config((k) => Object.assign({ auto: true }, x.settings || {})[k]);
    w.outside = (c) => { w.s.outside = c === null ? null : { c: c, at: w.now }; };
    w.step = (n, dt) => {
        let reqs = [];
        for (let i = 0; i < (n || 1); i++) {
            w.now += dt === undefined ? 1000 : dt;
            if (w.s.outside) w.s.outside.at = w.now;              // car.js polls it every minute
            const out = w.plan.step(w.now, w.s, w.cfg);
            reqs = reqs.concat(out.requests);
            w.sent = w.sent.concat(out.requests);
            if (out.offAt) w.offAt = out.offAt;
            out.requests.forEach((r, j) => {
                const k = r.kind === 'wheel' ? 'SW' : r.side, id = out.ids[j];
                if (w.fails) return w.plan.failed(w.now, k, w.fails, id);
                if (!w.answers) return w.flying.push({ k: k, id: id });    // w.answer() / w.fail() later
                w.plan.answered(w.now, k, id);
                if (!w.takes) return;
                if (r.kind === 'seat') w.s.seats[r.side] = r.level;
                else w.s.wheel.on = r.on;
            });
            if (w.blind) { w.s.seats = { DR: null, PS: null }; w.s.wheel = null; }
        }
        return reqs;
    };
    /** The car off for min minutes (vehicle state 5), then ready (10). */
    w.drive = (offMin) => { w.s.cond = 5; w.step(1); w.now += (offMin === undefined ? 600 : offMin) * 60000; w.s.cond = 10; };
    w.notes = () => w.plan.notes.map((n) => n.text);
    /** The car answers the oldest request still on its way (w.answers false), or it fails so (the kit's timeout). */
    w.answer = () => { const f = w.flying.shift(); if (f) w.plan.answered(w.now, f.k, f.id); };
    w.fail = (why) => { const f = w.flying.shift(); if (f) w.plan.failed(w.now, f.k, why, f.id); };
    return w;
}

module.exports = { ROOT, APP, H, log, signals, world };
