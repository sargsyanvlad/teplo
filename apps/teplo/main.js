'use strict';
/**
 * Teplo - the seats' and the steering wheel's heating at a cold start, for a BMW with iDrive 7 (MGU).
 *
 * Runs in the background from the head unit's boot (app.json "autostart"): once a drive, when the car is ready and
 * it is cold outside, it asks the car for the seat levels and the wheel heating the settings name, then lowers or
 * ends them after their time; a change by hand always wins. Off by default (Settings > Heat by itself).
 * The page shows the outside temperature, each seat and the wheel (what the car says and what Teplo did), the last
 * notes, and two buttons: Heat now (the settings' levels, whatever the temperature) and Stop. The Log button turns it
 * to the log: the car link, the log's key lines or all of it, and the log as QR codes for a phone.
 *
 * heat.js decides (pure), car.js reads the car and sends the only two requests it permits, journal.js keeps the
 * switch-off's time, page.js draws, logview.js draws the log and qrphone.js makes its codes.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const mgu = require('./kit/mgu');
const H = require('./heat');
const { Car, describe, IF } = require('./car');
const { Journal } = require('./journal');
const Page = require('./page');
const LogView = require('./logview');
const QR = require('./qrphone');

const TICK_MS = 1000;
const LOG_BYTES = 96 * 1024;            // the log page reads the file's last this many bytes
const LOG_READ_MS = 2000;               // and again at most this often while it shows

/** The file's last n bytes from a whole line on ('' when there is no file). */
function tail(file, n) {
    try {
        const fd = fs.openSync(file, 'r'), st = fs.fstatSync(fd), k = Math.min(st.size, n), buf = Buffer.alloc(k);
        fs.readSync(fd, buf, 0, k, st.size - k);
        fs.closeSync(fd);
        const s = buf.toString('utf8');
        return k < st.size ? s.slice(s.indexOf('\n') + 1) : s;
    } catch (e) { return ''; }
}

/** The app's core: built once (the background, or the first start when there is none). */
async function core(bg) {
    const log = bg.log, settings = bg.settings;
    const journal = new Journal(bg.dataDir, log);
    const car = new Car({ signals: bg.signals, log: log });
    const plan = new H.Plan({ uptimeS: os.uptime(), offAt: journal.get('offAt') || 0 });
    const cfg = () => H.config((k) => settings.get(k));
    const listeners = [];
    const kick = () => listeners.forEach((fn) => { try { fn(); } catch (e) { /* a page gone */ } });
    const keyOf = (r) => (r.kind === 'wheel' ? 'SW' : r.side);

    /** Sends request r (id: the plan's, so its answer or failure goes back to the request it belongs to). */
    function send(r, id) {
        log.info('request: ' + describe(r));
        car.send(r).then((m) => {
            log.info('request ' + describe(r) + ': ' + m);
            plan.answered(Date.now(), keyOf(r), id);
            flush();
            kick();
        }, (e) => {
            const why = String(e && e.message || e);
            log.warn('request ' + describe(r) + ' failed: ' + why);
            plan.failed(Date.now(), keyOf(r), why, id);
            flush();
        });
    }
    function flush() {
        const notes = plan.drain();
        notes.forEach((n) => log.info('plan: ' + n));
        if (notes.length) kick();
    }
    function tick() {
        const out = plan.step(Date.now(), car.snapshot(), cfg());
        if (out.offAt) journal.set('offAt', out.offAt);
        out.requests.forEach((r, i) => send(r, out.ids[i]));
        flush();
        if (out.requests.length) kick();
    }

    await car.watch();
    log.info('Teplo ' + (bg.spec && bg.spec.version) + ' started: head unit up ' + Math.round(os.uptime()) + ' s, automatic heating ' +
        (cfg().auto ? 'on' : 'off') + ', last switch-off ' + (journal.get('offAt') ? new Date(journal.get('offAt')).toISOString() : 'not known'));
    const timer = setInterval(() => { try { tick(); } catch (e) { log.error('tick: ' + (e && e.stack || e)); } }, TICK_MS);
    if (timer.unref) timer.unref();
    if (bg.onPanic) bg.onPanic((on) => { plan.halt(Date.now(), on); flush(); });

    return {
        car, plan, settings,
        onChange(fn) { listeners.push(fn); },
        /** The page's buttons: 'heat' (Heat now) or 'stop'. */
        act(name) {
            const now = Date.now(), s = car.snapshot();
            if (name === 'heat') plan.heatNow(now, s, cfg());
            else if (name === 'stop') plan.stop(now, s);
            tick();
        },
        view() {
            const now = Date.now(), s = car.snapshot();
            return Object.assign(plan.view(now, s), { cfg: cfg(), subs: Object.assign({}, car.subs), raw: car.raw, cabinRaw: s.cabinRaw, version: bg.spec && bg.spec.version });
        },
    };
}

mgu.run({
    async background(bg) { return core(bg); },
    async start(ctx) {
        const { ui, log } = ctx;
        const app = ctx.background || await core(ctx);
        ctx.teplo = app;                // the bench's handle; nothing on the car reads it
        let drawPending = false, showLog = false, logRead = { at: 0, entries: [] };
        const logFile = path.join(ctx.dataDir, ctx.spec.id + '.log'), appName = ctx.spec.id + ' ' + ctx.spec.version;
        const actions = { heat: () => app.act('heat'), stop: () => app.act('stop') };
        const logPage = LogView.controller({
            qrPages(size) { const p = QR.build(logFile, size, appName); log.info('log page: ' + p.length + ' QR codes for the phone (' + size + ')'); return p; },
            qrEncode: (text, size) => QR.encode(text, size),
            close() { showLog = false; },
            changed() { kick(); },
        });
        ui.onClick('BTN_HEAT', actions.heat);
        ui.onClick('BTN_STOP', actions.stop);
        ui.onClick('BTN_LOG', () => {
            showLog = !showLog;
            if (showLog) { logPage.open(); logRead.at = 0; log.info('log page opened'); }
            kick();
        });
        ctx.teploPage = { log: () => showLog, logPage: logPage };          // the bench's handle

        function logEntries() {
            if (Date.now() - logRead.at > LOG_READ_MS) logRead = { at: Date.now(), entries: LogView.parse(tail(logFile, LOG_BYTES)) };
            return logRead.entries;
        }
        async function render() {
            drawPending = false;
            const t = ctx.theme(), cv = ctx.canvas(1600, 520).clear(t.bg), v = app.view();
            if (showLog) {
                const links = Object.keys(IF).map((k) => [IF[k].split('.').pop(), v.subs[IF[k]]]);
                logPage.draw(cv, t, { entries: logEntries(), links: links, raw: v.raw, now: Date.now() });
            } else Page.draw(cv, t, v, actions, Date.now());
            await ui.image('MAIN_GFX', cv);
        }
        function kick() { if (!drawPending) { drawPending = true; setImmediate(() => { if (loop) loop.kick(); else render().catch(() => null); }); } }
        app.onChange(kick);
        const loop = ctx.loop('MAIN', 2, render);
        render().then(() => log.info('first frame done')).catch((e) => log.warn('first render: ' + e));
    },
});
