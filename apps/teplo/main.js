'use strict';
/**
 * Teplo - the seats' and the steering wheel's heating at a cold start, for a BMW with iDrive 7 (MGU).
 *
 * Runs in the background from the head unit's boot (app.json "autostart"): once a drive, when the car is ready and
 * it is cold outside, it asks the car for the seat levels and the wheel heating the settings name, then lowers or
 * ends them after their time; a change by hand always wins. Off by default (Settings > Heat by itself).
 * The page shows the outside temperature, each seat and the wheel (what the car says and what Teplo did), the last
 * notes, and two buttons: Heat now (the settings' levels, whatever the temperature) and Stop.
 *
 * heat.js decides (pure), car.js reads the car and sends the only two requests it permits, journal.js keeps the
 * switch-off's time, page.js draws.
 */
const os = require('os');
const mgu = require('./kit/mgu');
const H = require('./heat');
const { Car, describe } = require('./car');
const { Journal } = require('./journal');
const Page = require('./page');

const TICK_MS = 1000;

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

    function send(r) {
        log.info('request: ' + describe(r));
        car.send(r).then((m) => log.info('request ' + describe(r) + ': ' + m), (e) => {
            const why = String(e && e.message || e);
            log.warn('request ' + describe(r) + ' failed: ' + why);
            plan.failed(Date.now(), keyOf(r), why);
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
        out.requests.forEach(send);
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
            return Object.assign(plan.view(now, s), { cfg: cfg(), subs: Object.assign({}, car.subs), cabinRaw: s.cabinRaw, version: bg.spec && bg.spec.version });
        },
    };
}

mgu.run({
    async background(bg) { return core(bg); },
    async start(ctx) {
        const { ui, log } = ctx;
        const app = ctx.background || await core(ctx);
        ctx.teplo = app;                // the bench's handle; nothing on the car reads it
        let drawPending = false;
        const actions = { heat: () => app.act('heat'), stop: () => app.act('stop') };
        ui.onClick('BTN_HEAT', actions.heat);
        ui.onClick('BTN_STOP', actions.stop);

        async function render() {
            drawPending = false;
            const t = ctx.theme(), cv = ctx.canvas(1600, 520).clear(t.bg);
            Page.draw(cv, t, app.view(), actions, Date.now());
            await ui.image('MAIN_GFX', cv);
        }
        function kick() { if (!drawPending) { drawPending = true; setImmediate(() => { if (loop) loop.kick(); else render().catch(() => null); }); } }
        app.onChange(kick);
        const loop = ctx.loop('MAIN', 2, render);
        render().then(() => log.info('first frame done')).catch((e) => log.warn('first render: ' + e));
    },
});
