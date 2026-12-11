# Teplo: status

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
