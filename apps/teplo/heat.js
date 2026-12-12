'use strict';
/**
 * heat.js - Teplo's plan: when to heat, what, and for how long. Pure: no timers, no I/O, no clock of its own.
 * main.js feeds it the car's values (car.js snapshot()) and the settings once a second (step()) and sends what it
 * asks for through car.js, the one gate to the car. Every decision is said in plain words (notes), for the page
 * and the log.
 *
 * A drive starts when the car's vehicle state turns drive-ready (10) after the car was seen off (5 or lower, or 12),
 * or when the first state this process sees is drive-ready while the head unit is fresh from a boot (it boots with
 * the car). Once a drive, within START_WINDOW_MS, if automatic heating is on (off by default), the car was off long
 * enough (not a short stop) and the outside temperature is known and below a threshold: each seat to its level, the
 * steering wheel on. Then every channel is watched:
 *   - a request is on its way until the car answers it or it fails (the kit sends one call at a time, and a call
 *     the car does not answer holds the line 5 s): nothing more is sent to that channel meanwhile, and Heat now
 *     leaves it as it is;
 *   - the car's own status must show the request within SETTLE_MS of its answer, else it is asked once more, then
 *     left alone; a request with neither an answer nor an error in FLY_MS is left too;
 *   - a change by hand ends Teplo's part in that channel (the driver's choice wins, nothing is set back);
 *   - after its time a seat goes down to level 1 (or off, or stays) and the wheel off, only while still as Teplo set it;
 *   - a channel whose status the car does not send is set once and never touched again (Teplo cannot see a change
 *     by hand, so it changes nothing later).
 * Nothing is sent outside ignition on (7) and drive-ready (10). A switch-off ends the cycle. Stop all halts it.
 */

const SIDES = ['DR', 'PS'];
const CHANNELS = ['DR', 'PS', 'SW'];
const NAMES = { DR: 'driver seat', PS: 'passenger seat', SW: 'steering wheel' };
const READY = 10, IGNITION = 7;
const START_WINDOW_MS = 180000;     // after drive-ready: the outside temperature may come this late
const FRESH_MS = 5 * 60000;         // an outside temperature older than this is not used (car.js polls it every minute)
const SETTLE_MS = 6000;             // a request shows in the car's status within this of its answer, else it was not taken
const FLY_MS = 30000;               // a request with neither an answer nor an error this long is left (the kit times a call out at 5 s)
const GAP_MS = 3000;                // two requests to one channel at least this far apart
const TRIES = 2;                    // a request not taken is sent once more, then left
const BOOT_S = 300;                 // the head unit up less than this when the app starts: it booted with the car
const MAX_WRITES = 24;              // requests a drive, all channels together: a loop can never go on
const NOTES = 40;

const isOff = (c) => typeof c === 'number' && (c <= 5 || c === 12);
const canSend = (c) => c === READY || c === IGNITION;
const num = (v, d) => { const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN; return isFinite(n) ? n : d; };

/** A seat's level setting: 'auto' (by the outside temperature), or 0..3. */
function levelSetting(v, d) {
    if (v === undefined || v === null) return d;
    if (v === 'auto') return 'auto';
    if (v === 'off') return 0;
    const n = Math.round(num(v, -1));
    return n >= 0 && n <= 3 ? n : d;
}
/** A time setting in minutes; 0: the whole drive. */
const minutes = (v, d) => (v === 'drive' ? 0 : Math.max(1, num(v, d)));

/** The settings as numbers (the kit keeps a choice as its key, a string). get(key) -> the saved value. */
function config(get) {
    return {
        auto: get('auto') === true,
        seatsBelow: num(get('seatsBelow'), 5),
        wheelBelow: num(get('wheelBelow'), 5),
        driver: levelSetting(get('driver'), 'auto'),
        passenger: levelSetting(get('passenger'), 0),
        l2Below: num(get('l2Below'), 0),
        l3Below: num(get('l3Below'), -10),
        seatMin: minutes(get('seatMin'), 10),
        seatThen: ['one', 'off', 'keep'].indexOf(get('seatThen')) >= 0 ? get('seatThen') : 'one',
        wheel: get('wheel') !== false,
        wheelMin: minutes(get('wheelMin'), 15),
        offMin: Math.max(0, num(get('offMin'), 15)),
    };
}

/** The level 'auto' gives at t °C: 3 below l3Below, 2 below l2Below, else 1. */
function levelFor(t, cfg) { return t < cfg.l3Below ? 3 : t < cfg.l2Below ? 2 : 1; }

/** -3.5 -> "-3.5 °C", 4 -> "+4 °C". */
function degrees(t) { const r = Math.round(t * 2) / 2; return (r > 0 ? '+' : '') + r + ' °C'; }

/** A channel's state in words: a seat's level, the wheel on / off; null: not known. */
function said(k, v) { return v === null || v === undefined ? 'not known' : k === 'SW' ? (v ? 'on' : 'off') : v === 0 ? 'off' : 'level ' + v; }

/** What the car says a channel is now: a seat's level 0..3, the wheel true / false; null: not known. */
function statusOf(k, s) {
    if (k === 'SW') return s.wheel && typeof s.wheel.on === 'boolean' ? s.wheel.on : null;
    const v = s.seats && s.seats[k];
    return typeof v === 'number' ? v : null;
}

class Plan {
    /**
     * o.uptimeS: the head unit's uptime when this process started (s); o.offAt: when the car was last seen switching
     * off (ms, the journal: a head unit that slept since still knows it).
     */
    constructor(o) {
        const x = o || {};
        this.fresh = typeof x.uptimeS === 'number' && x.uptimeS < BOOT_S;
        this.offAt = x.offAt || 0;
        this.cond = undefined;
        this.sawOff = false;
        this.hadDrive = false;
        this.saidLate = false;
        this.drive = null;              // { at, cause, auto, why, decided, manual }
        this.ch = {};                   // DR / PS / SW -> { want, stage, by, sentAt, tries, ok, okAt, until, minutes, done, unverified, note }
        this.writes = 0;
        this.seq = 0;                   // the requests' ids (answered() / failed() name the one they belong to)
        this.halted = false;
        this.notes = [];                // [{ at, text }], the newest last
        this.pending = [];              // notes not yet taken by drain() (for the log)
    }

    _say(now, text) {
        this.notes.push({ at: now, text: text });
        if (this.notes.length > NOTES) this.notes.shift();
        this.pending.push(text);
        return text;
    }

    /** The notes since the last drain(), for the log. */
    drain() { const p = this.pending; this.pending = []; return p; }

    /**
     * One step: s = car.js snapshot(), cfg = config(). Returns { requests: [{ kind: 'seat', side, level } |
     * { kind: 'wheel', on }], ids: each request's id (for answered() / failed()), offAt: ms when the car was just seen
     * switching off (to keep in the journal), else 0 }.
     */
    step(now, s, cfg) {
        const out = { requests: [], ids: [], offAt: 0 };
        const c = s.cond;
        if (c !== undefined && c !== this.cond) this._condition(now, c, cfg, out);
        if (this.halted) return out;
        const d = this.drive;
        if (d && !d.decided) this._decide(now, s, cfg);
        if (canSend(c)) CHANNELS.forEach((k) => { if (this.ch[k] && !this.ch[k].done) this._watch(now, k, s, cfg, out); });
        return out;
    }

    _condition(now, c, cfg, out) {
        const was = this.cond;
        this.cond = c;
        if (isOff(c)) {
            this.sawOff = true;
            // the switch-off's time only when seen live: an app that starts with the car off (the head unit woken by
            // the key) keeps the journal's, or a night parked would look like a short stop
            if (was !== undefined && !isOff(was)) {
                this.offAt = now;
                out.offAt = now;
            }
            if (this.drive) this._say(now, 'the car is switching off: the cycle ends');
            this.drive = null;
            this.ch = {};
            return;
        }
        if (c !== READY || was === READY) return;
        if (this.sawOff) return this._newDrive(now, cfg, 'the car is ready after a switch-off');
        if (this.fresh && !this.hadDrive) return this._newDrive(now, cfg, 'the head unit started with the car');
        if (!this.hadDrive && !this.saidLate) {
            this.saidLate = true;
            this._say(now, 'Teplo started during a drive: no automatic heating until the next one (Heat now works)');
        }
    }

    _newDrive(now, cfg, cause) {
        this.sawOff = false;
        this.hadDrive = true;
        this.ch = {};
        this.writes = 0;
        const d = { at: now, cause: cause, auto: true, why: '', decided: false, manual: false };
        if (this.offAt && cfg.offMin && now - this.offAt < cfg.offMin * 60000) {
            d.auto = false;
            d.why = 'a short stop (off ' + Math.max(0, Math.round((now - this.offAt) / 60000)) + ' min, a new drive after ' + cfg.offMin + ' min)';
        }
        this.drive = d;
        this._say(now, 'a new drive: ' + cause + (d.why ? '; ' + d.why : ''));
    }

    _outside(now, s) {
        const o = s.outside;
        return o && typeof o.c === 'number' && o.at && now - o.at < FRESH_MS ? o.c : null;
    }

    /** Automatic heating, once a drive. */
    _decide(now, s, cfg) {
        const d = this.drive;
        if (!cfg.auto) { d.decided = true; return this._say(now, 'automatic heating is off (Settings)'); }
        if (!d.auto) { d.decided = true; return this._say(now, 'no automatic heating: ' + d.why); }
        if (!canSend(s.cond)) return null;
        const t = this._outside(now, s);
        if (t === null) {
            if (now - d.at < START_WINDOW_MS) return null;
            d.decided = true;
            return this._say(now, 'the car sent no outside temperature: no automatic heating this drive');
        }
        d.decided = true;
        const seats = t < cfg.seatsBelow, wheel = cfg.wheel && t < cfg.wheelBelow;
        if (!seats && !wheel) {
            return this._say(now, 'not cold: ' + degrees(t) + ' outside (seats below ' + degrees(cfg.seatsBelow) +
                (cfg.wheel ? ', wheel below ' + degrees(cfg.wheelBelow) : '') + ')');
        }
        this._say(now, 'a cold start: ' + degrees(t) + ' outside');
        if (seats) SIDES.forEach((k) => this._seat(now, k, t, s, cfg, 'auto'));
        if (wheel) this._take(now, 'SW', true, cfg.wheelMin, s, 'auto');
        return null;
    }

    _seat(now, k, t, s, cfg, by) {
        const set = cfg[k === 'DR' ? 'driver' : 'passenger'];
        const level = set === 'auto' ? (t === null ? 2 : levelFor(t, cfg)) : set;
        if (level > 0) this._take(now, k, level, cfg.seatMin, s, by);
    }

    /** Teplo takes a channel: want (a level, or true for the wheel), for min minutes (0: the whole drive). */
    _take(now, k, want, min, s, by) {
        const cur = statusOf(k, s), old = this.ch[k];
        // a request still on its way or not yet shown by the car: asked already (a second Heat now sent it twice)
        if (old && !old.done && (old.flying || !old.ok)) return this._say(now, NAMES[k] + ': asked already, waiting for the car');
        if (k === 'SW') {
            if (s.wheel && s.wheel.coded === false) return this._say(now, 'steering wheel: its heating is not coded on this car');
            if (cur === true) return this._say(now, 'steering wheel: already on, left as it is');
        } else if (cur !== null && cur >= want) {
            return this._say(now, NAMES[k] + ': already ' + said(k, cur) + ', left as it is');
        }
        this.ch[k] = { want: want, stage: 'on', by: by, sentAt: 0, tries: 0, ok: false, okAt: 0, until: 0, minutes: min, done: false, end: '', unverified: false, note: '',
            flying: false, id: 0 };
        this._say(now, NAMES[k] + ': ' + said(k, want) + (min ? ' for ' + min + ' min' : ' for the drive'));
        return null;
    }

    _send(now, k, ch, out) {
        if (now - ch.sentAt < GAP_MS) return;
        if (this.writes >= MAX_WRITES) {
            ch.done = true;
            ch.end = 'limit';
            this._say(now, NAMES[k] + ': ' + MAX_WRITES + ' requests this drive already, Teplo sends nothing more');
            return;
        }
        ch.sentAt = now;
        ch.tries++;
        ch.flying = true;
        ch.id = ++this.seq;
        this.writes++;
        out.requests.push(k === 'SW' ? { kind: 'wheel', on: ch.want } : { kind: 'seat', side: k, level: ch.want });
        out.ids.push(ch.id);
    }

    _watch(now, k, s, cfg, out) {
        const ch = this.ch[k], st = statusOf(k, s);
        if (!ch.sentAt) return this._send(now, k, ch, out);
        if (!ch.ok) {
            if (st === ch.want) {
                ch.ok = true;
                ch.okAt = now;
                if (ch.stage === 'on') {
                    if (ch.minutes) ch.until = now + ch.minutes * 60000;
                    ch.note = 'the car shows ' + said(k, st);
                } else {
                    ch.done = true;
                    this._say(now, NAMES[k] + ': ' + said(k, st) + ' as asked; Teplo is done with it');
                }
                return null;
            }
            if (ch.flying) {
                // on its way: no second request behind it (Dec 2026: a retry went 6 s after the first was queued,
                // while it still waited behind the other seat's unanswered write)
                if (now - ch.sentAt < FLY_MS) return null;
                ch.flying = false;
                ch.done = true;
                ch.end = 'noanswer';
                return this._say(now, NAMES[k] + ': no answer and no error in ' + FLY_MS / 1000 + ' s; left alone');
            }
            if (now - ch.sentAt < SETTLE_MS) return null;
            if (st === null) {
                ch.done = true;
                ch.unverified = true;
                return this._say(now, NAMES[k] + ': asked for ' + said(k, ch.want) + ', but the car sends no status: Teplo cannot check it and changes nothing more');
            }
            if (ch.tries < TRIES) return this._send(now, k, ch, out);
            ch.done = true;
            ch.end = 'refused';
            return this._say(now, NAMES[k] + ': the car did not take ' + said(k, ch.want) + ' (it shows ' + said(k, st) + '); left alone');
        }
        if (st !== null && st !== ch.want) {
            ch.done = true;
            ch.end = 'hand';
            return this._say(now, NAMES[k] + ': changed by hand to ' + said(k, st) + ', left as you set it');
        }
        if (ch.until && now >= ch.until) return this._then(now, k, ch, cfg);
        return null;
    }

    /** A channel's time is up: a seat down to level 1 (or off, or kept), the wheel off. */
    _then(now, k, ch, cfg) {
        let want;
        if (k === 'SW') want = false;
        else if (cfg.seatThen === 'off') want = 0;
        else if (cfg.seatThen === 'one' && ch.want > 1) want = 1;
        else {
            ch.done = true;
            return this._say(now, NAMES[k] + ': ' + ch.minutes + ' min passed, left at ' + said(k, ch.want));
        }
        Object.assign(ch, { want: want, stage: 'then', sentAt: 0, tries: 0, ok: false, until: 0, flying: false });
        return this._say(now, NAMES[k] + ': ' + ch.minutes + ' min passed, to ' + said(k, want));
    }

    /** Heat now (the page's button): the configured levels whatever the temperature and the automatic switch. */
    heatNow(now, s, cfg) {
        if (this.halted) return this._say(now, 'Heat now: Stop all is on, nothing is sent');
        if (!canSend(s.cond)) return this._say(now, 'Heat now: the car is not on (ignition or ready), nothing is sent');
        const t = this._outside(now, s);
        if (!this.drive) this.drive = { at: now, cause: 'Heat now', auto: false, why: 'Heat now', decided: true, manual: true };
        this.drive.decided = true;
        this.drive.manual = true;
        this._say(now, 'Heat now' + (t === null ? '' : ' (' + degrees(t) + ' outside)'));
        const before = Object.keys(this.ch).filter((k) => !this.ch[k].done).length;
        SIDES.forEach((k) => this._seat(now, k, t, s, cfg, 'hand'));
        if (cfg.wheel) this._take(now, 'SW', true, cfg.wheelMin, s, 'hand');
        if (cfg.driver === 0 && cfg.passenger === 0 && !cfg.wheel) this._say(now, 'nothing to heat: both seats and the wheel are off in Settings');
        return Object.keys(this.ch).filter((k) => !this.ch[k].done).length > before ? 'heating' : 'nothing new';
    }

    /** Stop (the page's button): what Teplo turned on and is still as it set it goes off; the rest is left. */
    stop(now, s) {
        let any = false;
        CHANNELS.forEach((k) => {
            const ch = this.ch[k];
            if (!ch || ch.done) return;
            const st = statusOf(k, s), on = k === 'SW' ? ch.want === true : ch.want > 0;
            if (ch.ok && st === ch.want && on) {
                Object.assign(ch, { want: k === 'SW' ? false : 0, stage: 'off', sentAt: 0, tries: 0, ok: false, until: 0, flying: false });
                any = true;
            } else ch.done = true;
        });
        if (this.drive) this.drive.decided = true;
        return this._say(now, any ? 'Stop: what Teplo turned on goes off' : 'Stop: nothing of Teplo\'s is on');
    }

    /** Stop all (the kit's, any app): on, Teplo drops every channel and sends nothing until it ends. */
    halt(now, on) {
        if (on === this.halted) return null;
        this.halted = on;
        if (on) {
            CHANNELS.forEach((k) => { const ch = this.ch[k]; if (ch && !ch.done) { ch.done = true; ch.end = 'halt'; } });
            if (this.drive) this.drive.decided = true;
        }
        return this._say(now, on ? 'Stop all: Teplo sends nothing and leaves the heating as it is' : 'Stop all ended');
    }

    /** The car answered request id (car.js resolved): the time for its status to show it runs from now. */
    answered(now, k, id) {
        const ch = this.ch[k];
        if (!ch || !ch.flying || (id !== undefined && ch.id !== id)) return;
        ch.flying = false;
        ch.sentAt = now;
    }

    /**
     * Request id failed (car.js threw): not sent, or sent with no answer (the kit's 5 s timeout): that channel is
     * left, unless the car shows it anyway. A failure of an earlier request (the channel asked anew since) is only said.
     */
    failed(now, k, why, id) {
        const ch = this.ch[k], live = !!ch && ch.flying && (id === undefined || ch.id === id);
        const silent = /timed out/i.test(String(why)), what = silent ? 'the car did not answer' : 'not sent';
        if (!live) return this._say(now, NAMES[k] + ': an earlier request: ' + what + ' (' + why + ')');
        ch.flying = false;
        if (ch.ok) return this._say(now, NAMES[k] + ': ' + what + ' (' + why + '), but the car shows ' + said(k, ch.want));
        if (!ch.done) { ch.done = true; ch.end = silent ? 'noanswer' : 'failed'; }
        return this._say(now, NAMES[k] + ': ' + what + ' (' + why + '); left alone');
    }

    /** For the page. */
    view(now, s) {
        return {
            cond: this.cond, halted: this.halted, outside: this._outside(now, s),
            drive: this.drive ? Object.assign({}, this.drive) : null,
            channels: CHANNELS.map((k) => {
                const ch = this.ch[k] || null;
                return {
                    k: k, name: NAMES[k], status: statusOf(k, s), coded: k === 'SW' && s.wheel ? s.wheel.coded : null,
                    teplo: ch ? { want: ch.want, stage: ch.stage, ok: ch.ok, done: ch.done, end: ch.end, unverified: ch.unverified, by: ch.by, flying: ch.flying,
                        left: ch.until && !ch.done ? Math.max(0, ch.until - now) : null } : null,
                };
            }),
            notes: this.notes.slice(-6),
        };
    }
}

module.exports = {
    Plan, config, levelFor, degrees, said, statusOf, isOff, canSend,
    SIDES, CHANNELS, NAMES, READY, IGNITION, START_WINDOW_MS, FRESH_MS, SETTLE_MS, FLY_MS, GAP_MS, TRIES, BOOT_S, MAX_WRITES,
};
