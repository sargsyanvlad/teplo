# Teplo

> **Status: 0.1.0, not verified on a car.** Built and tested on the bench only. The steps for the first run on the car
> are in [docs/TEST_PLAN.ru.md](docs/TEST_PLAN.ru.md).

An mgu Store app for a BMW with iDrive 7 (MGU): the seats' and the steering wheel's heating by itself at a cold
start. Unofficial hobby project, not affiliated with BMW AG.

- **By itself, once a drive** (off until turned on in Settings): when the car is ready and it is colder outside than
  the threshold, each front seat to its level and the steering wheel on.
- **Levels by the temperature**: 1, then 2 below 0 °C, then 3 below -10 °C (both editable), or a fixed level per seat.
- **For a time**: 5 to 30 minutes or the whole drive; then the seats go down to level 1 (or off, or stay) and the
  wheel off.
- **The driver's choice wins**: a seat or the wheel changed by hand is left as set; nothing already warm is touched;
  no heating again after a short stop (15 min, editable).
- **The page**: the outside temperature, each seat and the wheel (what the car says, what Teplo did, the minutes
  left), the last notes, **Heat now** and **Stop**.

It asks the car the way iDrive's own climate menu does (the head unit's climate services: a seat's level, the wheel
on / off) and nothing else: no diagnostics, no coding, no ventilation, no rear seats. See `CLAUDE.md` for the rules
and `NOTICE` for where the facts come from.

## On the bench
```
node test/run_all.js
node tools/preview.js      # preview/*.png: the page in four states
```
