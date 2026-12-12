# The seat write on iDrive 7: what is known (Dec 12 2026)

Why this note: on the owner's G05 (2019, iDrive 7), Teplo 0.2.0's seat write
`Climate.operationStratificationSeatHeating` got **no answer** five times out of five (Dec 11 and 12 2026; the kit's
5 s timeout), and the seats stayed off. Below is what public projects say about this write and the other ways to the
seat heating, and what Teplo does with it. Facts only: no code of any project below is in Teplo (NOTICE).

## What the head unit offers
- **Climate** (`de.bmw.infotainment.climate.Climate`, service 0xB511): the climate unit of G-series cars. Seat
  status `statusSeatHeatingDR` 0x8013 / `PS` 0x8015 (level 0-3; 15 invalid). Write-only fields (no status of their
  own): `operationStratificationSeatHeating`, `seatHeatingLamination`, `seatAutoClimateDR/PS/DRR/PSR`,
  `operationAURAPerso`, `armSupportHeating`. Offered on a G30 (a probe of its services, Dec 2 2026:
  [probe.txt](https://github.com/jaimeen77-cmyk/apps/blob/main/tests/cluster_redline/fixtures/cars/id65-g30-2026-12-02/probe.txt), MIT).
  The G05 sends Teplo its seat status (the page reads "Car: off"), so it is offered there too.
- **ClimateMaster** (`de.bmw.infotainment.climate.climatemaster.ClimateMaster`, 0xB09A): the newer climate units'
  service, with methods `requestSeatClimateSeatHeating` and `requestSteeringWheelHeating`. **Not offered on iDrive 7
  cars seen so far:** a G30 (the probe above: offered false), Start Climate's car (every request "Service
  unavailable", its 0.3.0 commit, [arefahmad/idrive7-apps](https://github.com/arefahmad/idrive7-apps), MIT), a G20
  (nothing behind it: [james10424/idrive7-custom CHANGELOG](https://github.com/james10424/idrive7-custom), Custom
  Cluster 0.1.61, MIT). Not a route for the G05.
- **SteeringWheelClimate** (`de.bmw.body.steeringwheelcomfort.SteeringWheelClimate`, 0x5002): `heatingState`
  {functionalityCoded, availability, heating}, method `requestHeating` (requestor 5 bytes, heating bool), **no reply
  payload**. A G82: heating went false to true after the request with a zero requestor
  ([IterioDev seats.js](https://github.com/IterioDev/car-apps/blob/main/tools/iteriodev-overlays/seats.js) notes, no
  open licence). That empty answer is what 0.2.0 threw on (fixed in 0.2.1).

## The write Teplo sends, against the ones that worked
`operationStratificationSeatHeating` is 17 bytes: 4 stratification bytes (the heat's **distribution** between the
cushion and the backrest, which iDrive's own seat heating setting changes; owner's manuals of older X5s describe it,
e.g. [2013 X5](https://www.manualsdir.com/manuals/661575/bmw-2013-x5.html?page=52)), 8 seat stages (heater and
ventilation of 4 seats), the neck heaters' and the 3-tier parts.

| Project | Car | Stratification bytes | Stages not asked | Result |
|---|---|---|---|---|
| IterioDev seats.js (raw bytes, legacy Climate) | G82, Nov 2 2026 | **31** | KEINE_AKTION (4) | answered; `statusSeatHeatingDR` 0 -> 1 |
| alexp50 remote-telemetry-bridge ([bridge.js](https://github.com/alexp50/bmw-apps/blob/main/components/remote-telemetry-bridge/files/bridge.js), MIT) | not said | **31** (Climate2's version of the field) | 4 | not said |
| Start Climate 0.4.0 (MIT; Teplo's source) | not said | 255 | KEINE_AKTION | not said |
| Teplo 0.2.0 | G05, Dec 11-12 2026 | 255 | KEINE_AKTION | **no answer, 5 of 5** |

The one difference between Teplo's write and the one that worked on a car is the stratification bytes: **255 against
31**. A stratification byte is a 5-bit value whose "no change" is 31; 255 is out of its range, and a handler that
range-checks it may drop the request without an answer. That is the likeliest cause, not a proven one.

**Teplo 0.2.1 sends 31** (car.js `NO_DISTRIBUTION`). Same field, same request: nothing new leaves the app.

## If 31 is not answered either
Other things that could stop it, and what would tell:
- **The climate in AUTO with BMW's automatic seat heating:** for a zone whose climate runs in AUTO, iDrive 8's HMI
  sends `operationAURAPerso` instead, and the manual write did nothing on an M2 (IterioDev's notes, Nov 5 2026). On
  the G05 BMW's automatic seat heating is a coding option; Start Climate's car read its fields all invalid. Try with
  AUTO off.
- **The head unit not passing an app's write to this field:** IterioDev wrote through its own tool, not as an mgu
  app. Against it: Start Climate's writes to `Climate2` (temperature, remote-start climate) were taken from an app.
- Other writes, each a new request (Teplo's hard rules: **the owner's say-so first**):
  - `Climate.seatHeatingLamination`: members `operationStratificationSeatHeaterDR/PS/DRR/PSR` and
    `operationFunctionStageSeatHeaterDR/PS/...`; alexp50's Rear Comfort switches a G12's rear seats with it
    (stratification 8, the rest `SIGNAL_UNBEFUELLT`; [control.js](https://github.com/alexp50/bmw-apps/blob/main/apps/rear_comfort/control.js), MIT).
    The front seats' members exist; not seen used on a car.
  - `Climate2.operationStratificationSeatHeating` (alexp50's bridge: 31, stages 4); not seen confirmed on a car.
  - Diagnostics to the seat modules SMFA / SMBF (NamelsMissing/mgu-apps, GPL, proven on a 2021 G05): forbidden by
    Teplo's rules.

## What the next run must show
The Log page, KEY LINES, after one Heat now: `request driver seat STUFE_n: taken by the climate service` (an answer)
or `the car did not answer`; the raw `statusSeatHeatingDR` lines; for the wheel `answered (nothing returned)` and the
raw `heatingState` lines (heating true?). And whether the climate's AUTO light was on.
