# Teplo: status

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
