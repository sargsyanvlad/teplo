# Teplo: notes for Claude Code

Read this first, then `STATUS.md` and `docs/TEST_PLAN.ru.md`.

## What this is
An mgu Store app for a BMW with iDrive 7 (MGU): the seats' and the steering wheel's heating by itself at a cold
start, with settings for when, how warm and how long, and a page with Heat now / Stop. Built for the owner's G05 X5
2019 xDrive40i (I-Step 07/2020, rooted, mgu Store). "Teplo" is the Russian "тепло", "warmth".
The owner asked for "our own Heating Comfort" (NamelsMissing/mgu-apps, GPL-3.0: read for facts only) with settings and
configuration (Dec 11 2026). The owner's other apps are separate repos: Neskuchno (the cluster, read-only by its hard
rule, so Teplo cannot live there) and Ogni (light shows over diagnostics). The owner chose a separate repo.

How it asks the car: not by diagnostics. Heating Comfort writes `2E D714` to the seat modules (SMFA / SMBF) over the
diagnostic transport, renewed every minute (the module drops it after about 120 s); Teplo uses the head unit's own
climate services, the requests iDrive's climate menu makes: `Climate.operationStratificationSeatHeating` (a field
write) for a seat's level and `SteeringWheelClimate.requestHeating` (a method) for the wheel. Their names and value
shapes come from public MIT apps (NOTICE); **none of it has been seen on this car yet**.

## Honest status
Built and tested on the bench (the plan in a simulated car, the car link with a fake signals module, the kit's
build with a stub SDK and its stub head unit). Never write "works" about the car: "passes on the bench", or exactly
what the car showed. The owner's car is a **G05** (X5, 2019, iDrive 7): use G05 facts (its front seats have their own
seat modules, SMFA and SMBF), not a G21's.
- What has run on the car: 0.2.0, Dec 11 2026 (one photo of the page): the page drew; the seat write timed out
  three times with no answer and the seats stayed off; `requestHeating` answered with nothing (0.2.0 threw on that:
  fixed in 0.2.1); the car showed the wheel off. Dec 12 2026 (photos of the page and the Log page): the passenger
  seat's write again unanswered twice, the second the plan's own retry while the first still waited (the kit sends one
  call at a time; fixed in 0.2.1: no retry while a request is on its way). STATUS.md has the lines.
- The seat write: `docs/SEAT_WRITE.md` (what public projects show of it, the routes, what needs the owner's say-so).
  Its stratification bytes are 31 ("no change") since 0.2.1; 0.2.0's 255 was never answered.

## Hard rules (do not relax without the owner's say-so)
- **Two requests only**, through `car.js` `permitted()`, the one gate: a front seat's level 0..3
  (`Climate.operationStratificationSeatHeating`: that seat's `STUFE_n`, every other part `KEINE_AKTION`, the
  stratification bytes 255) and the steering wheel on / off (`SteeringWheelClimate.requestHeating`). Never a
  diagnostic request (no TASU, no UDS), coding, seat ventilation, the rear seats, the neck heaters, the cabin
  temperature or any other climate or body function. `test/car.test.js` and `test/build.test.js` hold the line
  (the manifest's only setter and method, the source's only `set` / `call`).
- **Off by default** (`auto` false). Once a drive: a drive starts when the vehicle state turns 10 after the car was
  seen off (5 or lower, or 12), or at the head unit's boot with the car; not after a short stop (`offMin`, from the
  switch-off time kept in the journal, set only when seen live); not when the app started during a drive.
- **The driver's choice wins**: a channel changed by hand is left for the rest of the drive, never set back; a seat
  already as warm or warmer, a wheel already on, are not touched; a channel whose status the car does not send is
  asked once and never touched again. A request the car's status does not show within 6 s is asked once more, then
  left. At most 24 requests a drive, two to one channel at least 3 s apart.
- Nothing is sent outside ignition on (7) and drive-ready (10); a switch-off ends the cycle; the kit's Stop all drops
  every channel and sends nothing until it ends (the heating is left as it is: sending is what Stop all stops).
- Missing or stale data is never taken as cold: no outside temperature within 3 min of the start, no automatic
  heating (Heat now still works, at level 2 for an `auto` seat).
- Head unit runs Node 8.16.2: ES2017 only (`test/syntax.test.js`; eslint 8, or 9 with `ESLINT_USE_FLAT_CONFIG=false`).
- `kit/` is the MIT MGU App Kit, unchanged (`kit/UPSTREAM`, the same commit as Ogni's). No GPL code in this repo;
  facts only from GPL projects. Keep personal names out of repo files (LICENSE says "Teplo authors").
- Never ship a bench build (`tools/bench_build.sh` uses a stub SDK). Do not commit or push unless asked.

## Releases: versions, branches, merging (as the owner's other projects keep them)
mgu Store reads this repository's `main`. It offers every new commit on `main` as an update and installs one only
under a new version.
- **Every merge to `main` raises the version**, whatever it changes: a patch for a fix or a small change, a minor for
  new features. The version is in two places that must agree: `apps/teplo/app.json` and the `teplo` component in
  `mgu-repo.json`. `test/release.test.js` checks this against `origin/main`.
- Each version: an entry at the top of `STATUS.md` (`## <version> (<month year>): <what>`; on the bench only, or
  exactly what the car showed), the title of `docs/TEST_PLAN.ru.md`, and a step there for what the car has not shown.
- Branches: one per version, `teplo-<version>`. Never commit on `main` (the first commit, 0.1.0, is the repo's start).
- Commits only when the owner asks: unsigned (`git -c commit.gpgsign=false commit`; 1Password signing fails here), no
  attribution lines, no personal names. Before a commit `node test/run_all.js` passes, with the lint.
- GitHub: `GH_TOKEN=$(gh auth token --user sargsyanvlad)` per command; never switch the gh account. Push with
  `git -c credential.helper= -c credential.helper='!f() { echo username=x-access-token; echo "password=$(gh auth token --user sargsyanvlad)"; }; f' push ...`.
  No force push.
- PRs into `main`, titled `<version>: <what changed>`, with Why / the changes / Not verified on the car / Checks.
  Each is driven to Greptile 5/5 and its approval (the global rule), unless the owner says to merge at once.
- Merging: squash, subject `<PR title> (#N)`. Then check that `main` has the new version in both places.

## Layout
- `apps/teplo/` app.json (signals, settings, autostart), main.js (the background core and the page), heat.js (the
  plan: pure), car.js (reads, decoders, the gate and the two requests), journal.js (the switch-off time), page.js
  (drawing), logview.js (0.2.0: the Log page, the HMI bar's Log: the car link and its first values, the log's key
  lines or all, the codes for the phone; no require, the demo runs it too), qrphone.js (0.2.0: the log as QR codes a
  phone's camera reads as text, TEPLOLOG1, adapted from the owner's Ogni app), icon.png (`node tools/make_icon.js`),
  LICENSE, NOTICE
- `test/` heat (the plan through drives), car (decoders, the gate, the manifest, the source), build (the kit's build
  and stub head unit, the Log page opened in it), logview (the log read, its pages and buttons, the codes decoded
  back), demo, syntax, release; `test/fakes.js` (a fake signals module, a simulated car)
- `tools/` bench_build.sh, preview.js (`preview/*.png`, not committed), make_icon.js, eslint.config.json,
  make_demo.js + demo_template.html (the web demo), qrlog_decode.js (the phone's copied QR text back into the log)
- `docs/demo/index.html` the web demo (GENERATED by `node tools/make_demo.js`: the app's heat.js, car.js and page.js
  inlined unchanged beside a simulated car; `test/demo.test.js` fails when it is stale)
- `docs/TEST_PLAN.ru.md` the steps on the car (Russian)

## Commands
```
node test/run_all.js                                      # everything
TEPLO_ESLINT=<eslint 8 bin> node test/syntax.test.js      # with the lint (eslint 9: ESLINT_USE_FLAT_CONFIG=false)
node tools/preview.js                                     # the page in four states, preview/*.png
node tools/make_demo.js                                   # docs/demo/index.html after any change to the app or the template
pbpaste | node tools/qrlog_decode.js                      # the Log page's QR codes, copied by a phone, back into the log
```

## Not verified (needs the car)
Everything that touches the car: whether this car's head unit offers `Climate` (statusSeatHeatingDR / PS,
operationStratificationSeatHeating), `SteeringWheelClimate` (heatingState, requestHeating) and
`EnvironmentalInformation.ExteriorTemperature` to an app; whether the seat write and the wheel method switch the
heating (and `STUFE_0` / `heating: false` switch it off); the outside temperature's scaling (raw x 0.5 - 40 assumed)
and the seat status's shape (the log keeps the raw values); the vehicle states at a start and a switch-off; whether
mgu Store's autostart starts the app at the head unit's boot early enough for a cold start.
