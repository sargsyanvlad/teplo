# Teplo: status

## 0.2.1 (December 2026): the wheel's empty answer, no retry while a request is on its way; what 0.2.0 showed on the car
**The first run on the car** (0.2.0, Dec 11 2026, the owner's photo of the page; the owner's G05, 2019; requests at
15:48-15:49; no photo of the Log page yet):
- The page drew on the car's screen; the car's status of both seats and the wheel read **off**.
- **The seats:** the seat write (`Climate.operationStratificationSeatHeating`) got no answer from the climate service
  in 5 s, three times (the driver's seat once, the passenger's twice:
  `method call set:operationStratificationSeatHeating() ... timed out after 5000ms`), and the seats stayed off. Why is
  not known: the head unit may not pass this write from an app, or this firmware's climate service may ignore it. On a
  G05 the front seats are switched by their own seat modules (SMFA, SMBF; NamelsMissing/mgu-apps' notes, GPL, facts
  only); that app switches them with diagnostic jobs, which Teplo does not send (the hard rules).
- **The wheel:** `SteeringWheelClimate.requestHeating` answered with nothing, and 0.2.0 threw on writing that answer
  into its note (`Cannot read property 'slice' of undefined`), so it called the wheel not sent and left it alone. The
  car showed the wheel off; whether the request switched it on for a moment is not known (the Log page's raw
  `heatingState` lines will say).

**The second run** (0.2.0, Dec 12 2026, 13:02, the owner's photos of the page and of the Log page's first page, all
lines): the passenger seat's write got no answer again, twice (sessions 2694 and 2698, 13:02:47 and 13:02:52), and the
seats stayed off: five writes in two runs, none answered. The second write was **the plan's own retry**, logged at
13:02:44 while the first still waited: the kit sends one call at a time and an unanswered call holds the line its 5 s,
so the passenger seat's write waited behind the driver's, and the plan, counting its 6 s from the moment the request
was queued, asked again before the car had answered the first (most likely so: the photo shows the log's first page
only, not the Heat now press).

0.2.1:
- An empty answer is `answered (nothing returned)`; the plan then waits for the car's own status as for any request,
  and asks once more or says `the car did not take it`. The bench's fake car now answers with nothing, as the car
  does.
- A request is **on its way** until the car answers it or it fails (`heat.js`: `flying`, each request an id that
  `answered()` / `failed()` name): nothing more goes to that channel meanwhile, Heat now leaves it (`asked already,
  waiting for the car`), the 6 s for the car's status to show it run from the answer, and a request with neither an
  answer nor an error in 30 s is left (`FLY_MS`). A failure ends only its own request, and not one the car shows
  anyway.
- A timeout reads `the car did not answer` (the page: `Teplo: the car did not answer`), not `not sent`: the write
  went out.
- **The seat write's four stratification bytes (the heat's distribution between the cushion and the backrest) are
  31, their "no change", not 255.** The owner asked to study how this works (Dec 12 2026, `docs/SEAT_WRITE.md`): the
  one write of this field seen working on a car (IterioDev's notes, a G82: answered, the seat on) sends 31 there, as
  does another app (alexp50's bridge); Teplo's source, Start Climate, sent 255 with no result recorded. 255 is out of
  a 5-bit value's range: the likeliest reason the car never answered, not a proven one. The same field and request.

Not seen on a car. If 31 is not answered either: the climate's AUTO (BMW's automatic seat heating takes the seats
then), or another write (`seatHeatingLamination`, Climate2's version of the field), which needs the owner's say-so
(`docs/SEAT_WRITE.md`).

## 0.2.0 (December 2026): the log on the screen and for the phone, on the bench only
The owner: "добавь возможность логов" (Dec 11 2026). A **Log** button on the HMI bar turns the page to the log
(`apps/teplo/logview.js`):
- **Car link**: each of the five services Teplo watches, ok or why not, and the first value each signal sent (car.js's
  raw lines): what the first run on the car most needs to tell.
- **The log**, newest first, twelve lines a page: key lines (the start, the services, raw values, requests and the
  car's answers, the plan's notes, warnings and errors) or all of it; read from the app's log file every 2 s.
- **QR FOR PHONE**: the log as codes a phone's camera reads as text (`apps/teplo/qrphone.js`, TEPLOLOG1, from the
  owner's Ogni app, where the kit's own QR log showed nothing in an iPhone's camera); three sizes;
  `tools/qrlog_decode.js` puts the pasted pages back together. A code drawn by the page was read back by a browser's
  QR reader on the bench; not yet by a phone from the car's screen.
- The web demo has the Log page too, with the app's log lines (the QR codes need the log file on the car).
Not seen on a car.

## 0.1.1 (December 2026): a demo in the browser, on the bench only
The owner: "сделай демо" (Dec 11 2026). `docs/demo/index.html`: the app's own plan (`heat.js`), page (`page.js`) and
the gate and request values of `car.js`, inlined unchanged by `tools/make_demo.js`, beside a simulated car (the
outside temperature, start and switch-off, the heating buttons by hand, whether the car takes the requests and sends
its status), the app's settings from `app.json`, and the requests with what they carry. Scenarios: a cold morning, a
short stop, a seat changed by hand, a warm morning. `test/demo.test.js` fails when the demo is older than the code.
The app itself is unchanged; nothing seen on a car.

## 0.1.0 (December 2026): the first version, on the bench only
The owner: "давай сделаем наш Heating Comfort ... добавим возможность настройки и конфигурации" (Dec 11 2026).
- **Heats by itself at a cold start** (off until turned on in Settings): once a drive, when the car is ready and the
  outside temperature is below a threshold, each front seat to its level and the steering wheel on.
- **Settings**: the thresholds (seats, wheel), each seat's level (by the temperature: 1, 2 below 0 °C, 3 below
  -10 °C, both editable; or a fixed level, or off), how long (5 to 30 min, or the whole drive), then the seats down to
  level 1, off or as they are, the wheel off; no heating again after a stop shorter than 15 min (editable).
- **The driver's choice wins**: a change by hand is left; nothing already warm is touched.
- **The page**: the outside temperature, each seat and the wheel (what the car says and what Teplo did, the minutes
  left), the last notes, Heat now and Stop.
- How it asks the car: the head unit's climate services (the requests iDrive's climate menu makes), no diagnostics.
- Not seen on any car of the owner's. The raw values of every signal go to the log for the first run.
