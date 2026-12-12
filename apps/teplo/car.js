'use strict';
/**
 * car.js - Teplo's link to the car: what it reads (watch) and the only two things it may ask (send).
 *
 * Reads (the head unit's own services, as iDrive's climate menu and the instrument cluster read them):
 *   - de.bmw.infrastructure.VehicleCondition / VehicleCondition.statusConditionVehicle: the vehicle state (names or
 *     wire numbers: 1 PARKEN_BN_NIO, 2 PARKEN_BN_IO, 3 STANDFUNKTIONEN_KUNDE_NICHT_IM_FZG, 5 WOHNEN,
 *     7 PRUEFEN_ANALYSE_DIAGNOSE, 8 FAHRBEREITSCHAFT_HERSTELLEN, 10 FAHREN, 12 FAHRBEREITSCHAFT_BEENDEN);
 *   - de.bmw.infrastructure.EnvironmentalInformation / ExteriorTemperature.temperatureExterior: raw x 0.5 - 40 = °C,
 *     255 invalid (polled every minute: the car sends it only when it changes);
 *   - de.bmw.infotainment.climate.Climate / statusSeatHeatingDR, statusSeatHeatingPS: each seat's level in
 *     statusSeatHeaterDR / statusSeatHeaterPS, 0..3 (a larger number: invalid);
 *   - de.bmw.body.steeringwheelcomfort.SteeringWheelClimate / heatingState: heating (on / off) and
 *     functionalityCoded;
 *   - de.bmw.infotainment.climate.Climate2 / statusTemperatureInside: the cabin, raw, for the log only (its unit
 *     is not known: half degrees of the car's unit, as far as a public app saw on a car in °F).
 * Every raw value goes to the log the first few times it is new, for the test on the car.
 *
 * Asks (the one gate is permitted(); nothing else leaves the app):
 *   - a seat's level: Climate.operationStratificationSeatHeating (a field write, as iDrive's climate menu sends it):
 *     that seat's stage STUFE_0..STUFE_3, every other part KEINE_AKTION (no action), the four stratification bytes
 *     (the heat's distribution between the cushion and the backrest) 31, their "no change" (docs/SEAT_WRITE.md:
 *     0.2.0 sent 255 there, and the car never answered);
 *   - the steering wheel on / off: SteeringWheelClimate.requestHeating({ requestor: [0, 0, 0, 0, 0], heating }).
 * Never a diagnostic request, coding, seat ventilation, the rear seats, the neck heaters or any other climate part.
 * The field and method names and the value shapes come from public MIT-licensed apps (NOTICE); none of it has been
 * seen on this car yet.
 */

const IF = {
    COND: 'de.bmw.infrastructure.VehicleCondition',
    ENV: 'de.bmw.infrastructure.EnvironmentalInformation',
    CLIMA: 'de.bmw.infotainment.climate.Climate',
    CLIMA2: 'de.bmw.infotainment.climate.Climate2',
    WHEEL: 'de.bmw.body.steeringwheelcomfort.SteeringWheelClimate',
};
const SEAT_FIELD = 'operationStratificationSeatHeating';
const WHEEL_METHOD = 'requestHeating';
const KA = 'KEINE_AKTION';
const STAGES = ['STUFE_0', 'STUFE_1', 'STUFE_2', 'STUFE_3'];
const ZONES = ['Driver', 'Passenger', 'DriverRear', 'PassengerRear'];
const CONDITIONS = { PARKEN_BN_NIO: 1, PARKEN_BN_IO: 2, STANDFUNKTIONEN_KUNDE_NICHT_IM_FZG: 3, WOHNEN: 5,
    PRUEFEN_ANALYSE_DIAGNOSE: 7, FAHRBEREITSCHAFT_HERSTELLEN: 8, FAHREN: 10, FAHRBEREITSCHAFT_BEENDEN: 12 };
const RAW_LOGGED = 6;               // distinct raw values logged per signal
const NO_DISTRIBUTION = 31;         // a stratification byte's "no change" (a 5-bit value; 255 is out of its range)

/** The first value of key anywhere in v (the car wraps values in structs and lists). */
function find(v, key, depth) {
    const d = depth || 0;
    if (!v || typeof v !== 'object' || d > 6) return undefined;
    if (Object.prototype.hasOwnProperty.call(v, key)) return v[key];
    for (const k of Object.keys(v)) {
        const r = find(v[k], key, d + 1);
        if (r !== undefined) return r;
    }
    return undefined;
}

/** The vehicle state as a number (1..12), or undefined. */
function condOf(v) {
    const raw = find(v, 'statusConditionVehicle');
    const n = typeof raw === 'number' ? raw : CONDITIONS[raw];
    return typeof n === 'number' && n >= 1 && n <= 12 ? n : undefined;
}

/** The outside temperature in °C, or null (invalid, missing, implausible). */
function outsideOf(v) {
    const raw = find(v, 'temperatureExterior');
    if (typeof raw !== 'number' || raw === 255) return null;
    const c = raw * 0.5 - 40;
    return c >= -50 && c <= 70 ? c : null;
}

/** A seat's level 0..3, or null. side: 'DR' | 'PS'. */
function seatOf(v, side) {
    const raw = find(v, 'statusSeatHeater' + side);
    if (typeof raw === 'number') return raw >= 0 && raw <= 3 && Math.round(raw) === raw ? raw : null;
    if (typeof raw === 'string') { const i = STAGES.indexOf(raw); return i >= 0 ? i : null; }
    return null;
}

/** The steering wheel: { on: true / false / null, coded: true / false / null }. */
function wheelOf(v) {
    const h = find(v, 'heating'), c = find(v, 'functionalityCoded');
    return { on: typeof h === 'boolean' ? h : h === 0 || h === 1 ? h === 1 : null, coded: typeof c === 'boolean' ? c : null };
}

/** The only requests that may leave the app: a front seat's level 0..3, the steering wheel on / off. Exact shapes. */
function permitted(r) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) return false;
    const keys = Object.keys(r).sort().join(',');
    if (r.kind === 'seat') return keys === 'kind,level,side' && (r.side === 'DR' || r.side === 'PS') && [0, 1, 2, 3].indexOf(r.level) >= 0;
    if (r.kind === 'wheel') return keys === 'kind,on' && typeof r.on === 'boolean';
    return false;
}

/** The seat write's value: that seat's stage, every other part no action. */
function seatValue(side, level) {
    const o = {};
    ZONES.forEach((z) => { o['oPStratificationSeatHeaterAIC' + z] = NO_DISTRIBUTION; });
    ZONES.forEach((z) => { o['oPFunctionStageSeatHeaterAIC' + z] = KA; o['oPFunctionStageSeatClimateAIC' + z] = KA; });
    o.oPFunctionStageNeckHeaterAICDriver = KA;
    o.oPFunctionStageNeckHeaterAICPassenger = KA;
    o.oPFunctionNeckHeaterAICDriver = KA;
    o.oPFunctionNeckHeaterAICPassenger = KA;
    o.operationSeatHeaterAIC3Tier = KA;
    o['oPFunctionStageSeatHeaterAIC' + (side === 'DR' ? 'Driver' : 'Passenger')] = STAGES[level];
    return o;
}

/** The wheel method's argument. */
function wheelValue(on) { return { requestor: [0, 0, 0, 0, 0], heating: on }; }

/** A request in words, for the log. */
function describe(r) { return r.kind === 'seat' ? (r.side === 'DR' ? 'driver' : 'passenger') + ' seat ' + STAGES[r.level] : 'steering wheel ' + (r.on ? 'on' : 'off'); }

const short = (iface) => iface.split('.').pop();
/** Always a string: JSON.stringify gives undefined for undefined (a method that returns nothing, as requestHeating does on the car). */
const json = (v) => { try { const s = JSON.stringify(v); return s === undefined ? String(v) : s; } catch (e) { return String(v); } };

class Car {
    /** o.signals: the kit's signals module (or the bench's fake), o.log, o.now (ms clock). */
    constructor(o) {
        this.sig = o.signals;
        this.log = o.log;
        this.now = o.now || (() => Date.now());
        this.px = {};                    // interface -> proxy (from watch)
        this.subs = {};                  // interface -> 'ok' | error text
        this.raw = {};                   // signal -> raw values logged
        this.s = { cond: undefined, condAt: 0, outside: null, cabinRaw: null, seats: { DR: null, PS: null }, seatsAt: 0, wheel: null, wheelAt: 0 };
    }

    _seen(name, v) {
        const r = this.raw[name] || (this.raw[name] = []), j = json(v).slice(0, 300);
        if (r.length < RAW_LOGGED && r.indexOf(j) < 0) { r.push(j); this.log.info('raw ' + name + ': ' + j); }
    }

    /** Subscribes to every signal Teplo reads. Never throws: a missing service is logged and left out. */
    async watch() {
        const s = this.s;
        const w = (iface, handlers, opts) => Promise.resolve()
            .then(() => this.sig.watch(iface, '1', handlers, this.log, opts))
            .then((r) => {
                if (r && r.proxy) this.px[iface] = r.proxy;
                this.subs[iface] = r && r.error ? r.error : 'ok';
                this.log.info('watch ' + short(iface) + ': ' + this.subs[iface]);
            }, (e) => { this.subs[iface] = String(e && e.message || e); this.log.warn('watch ' + short(iface) + ': ' + this.subs[iface]); });
        await Promise.all([
            w(IF.COND, { VehicleCondition: (v) => { this._seen('VehicleCondition', v); const c = condOf(v); if (c !== undefined) { s.cond = c; s.condAt = this.now(); } } }),
            w(IF.ENV, { ExteriorTemperature: (v) => { this._seen('ExteriorTemperature', v); const c = outsideOf(v); s.outside = c === null ? null : { c: c, at: this.now() }; } }, { pollMs: 60000 }),
            w(IF.CLIMA, {
                statusSeatHeatingDR: (v) => { this._seen('statusSeatHeatingDR', v); s.seats.DR = seatOf(v, 'DR'); s.seatsAt = this.now(); },
                statusSeatHeatingPS: (v) => { this._seen('statusSeatHeatingPS', v); s.seats.PS = seatOf(v, 'PS'); s.seatsAt = this.now(); },
            }, { pollMs: 5000 }),
            w(IF.WHEEL, { heatingState: (v) => { this._seen('heatingState', v); s.wheel = wheelOf(v); s.wheelAt = this.now(); } }, { pollMs: 5000 }),
            w(IF.CLIMA2, { statusTemperatureInside: (v) => { this._seen('statusTemperatureInside', v); const t = find(v, 'temperatureInside'); s.cabinRaw = typeof t === 'number' ? t : null; } }, { pollMs: 60000 }),
        ]);
        return this;
    }

    /** What the car said last. */
    snapshot() {
        const s = this.s;
        return { cond: s.cond, condAt: s.condAt, outside: s.outside ? { c: s.outside.c, at: s.outside.at } : null, cabinRaw: s.cabinRaw,
            seats: { DR: s.seats.DR, PS: s.seats.PS }, wheel: s.wheel ? { on: s.wheel.on, coded: s.wheel.coded } : null };
    }

    /** Sends one permitted request; resolves with what the car answered, rejects when it could not be sent. */
    async send(r) {
        if (!permitted(r)) throw new Error('not permitted: ' + json(r));
        if (r.kind === 'seat') {
            const p = this.px[IF.CLIMA];
            if (!p) throw new Error('no climate service (' + (this.subs[IF.CLIMA] || 'not watched') + ')');
            await this.sig.set(p, SEAT_FIELD, seatValue(r.side, r.level), 5000);
            return 'taken by the climate service';
        }
        const p = this.px[IF.WHEEL];
        if (!p) throw new Error('no steering wheel service (' + (this.subs[IF.WHEEL] || 'not watched') + ')');
        const a = await this.sig.call(p, WHEEL_METHOD, wheelValue(r.on), 5000);
        return a === undefined ? 'answered (nothing returned)' : 'answered ' + json(a).slice(0, 200);
    }
}

module.exports = { Car, IF, SEAT_FIELD, WHEEL_METHOD, STAGES, permitted, seatValue, wheelValue, describe, condOf, outsideOf, seatOf, wheelOf, find };
