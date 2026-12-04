# AGAP Machine Touchscreen — interactive prototype (v1.0.0)

The touchscreen UI of the AGAP hybrid fish dryer (machine AGAP-001), built as one offline `index.html`. It covers every screen from 01 to 21, warnings W1 to W12, and a built-in simulation. It needs no login, pairing or connection screens.

## Open it
- **Tablet (Chrome / Safari):** double-click `index.html`. For kiosk use, choose *Add to Home Screen*, or tap **Tulong → FULL SCREEN**.
- **Raspberry Pi kiosk:** `chromium-browser --kiosk --noerrdialogs file:///home/pi/agap/index.html`
- The UI is a fixed 1280 × 720 canvas. It scales to any screen and letter-boxes the rest in navy. In portrait it shows a small "I-landscape ang tablet" hint.
- Fonts (Inter), icons (Lucide) and the logo are all embedded in the file. It needs no network, server or build step.

## Control it from `controller.html` (RovilC/AGAP-MobApp-Prototype)
The touchscreen uses the same public MQTT relays and message format as the phone app, so your existing controller works without changes.

1. Find the touchscreen's **4-digit code**. It is shown under **Tulong (Help)** and in the demo drawer (press the backtick key or tap with 3 fingers).
2. Open the controller: <https://rovilc.github.io/AGAP-MobApp-Prototype/controller.html>, or the `controller.html` in your repo.
3. Enter the code and tap **Connect**. Both devices need internet. Offline, the touchscreen still works normally and the bridge simply waits.

| Controller button | What happens on the touchscreen |
|---|---|
| ⚡ Power outage / Power back | W1 power outage (choose biomass or wait) / W1b power restored |
| Low battery | Battery set to 18 %, W10 |
| Heat dropped | W3 (switches the batch to biomass first if needed) |
| Not enough power | W11 insufficient supply |
| Door open | Opens the door (W7); tap again to close it |
| Machine problem | W8 scale fault; tap again to clear it |
| Emergency stop | Presses E-stop (W6); tap again to release it |
| Overheating / Overheat handled | W4 overheat / temperature back to the setpoint |
| Hardware 80 °C trip | W5 80 °C cutoff; tap again for the thermostat reset |
| Connection lost / Session expired | *(repurposed)* W9 temperature sensor fault / sensor restored |
| No new alerts | Acknowledges all non-critical warnings |
| Live machine / Simulated | Info toast only (the touchscreen is always simulated) |
| +1 hour / Finish batch | Advances the simulation 1 h / skips to "Tuyo na" |
| Drying clock | Test 600× · Figma 360× · Fast 90× · Medium 36× · Slow 15× · Real 1× |
| Go to screen | Every screen 01–21 plus every warning (it starts a demo batch when one is needed) |
| ← Back / Reset demo | Back one screen / reset to boot |

The touchscreen publishes its state to the controller every 2 s: screen, batch, chamber temperature, power and battery. The full snapshot is also included under `touch`.

## Speeds and keyboard shortcuts
`1` 1× · `2` 30× · `3` 90× (default; a full electric batch takes about 3 min) · `4` 300× · `5` 600×

`P` power · `D` door · `E` E-stop · `H` overheat · `C` 80 °C cutoff / reset · `F` fire low · `S` scale fault · `T` temperature sensor fault · `B` battery 18 % · `I` no heat source · `G` load fish · `X` skip to done · `L` language · `R` reset · backtick or `F2` opens the demo drawer (or tap with 3 fingers)

## Same-device control API (for a local control panel)
```js
AGAP.trigger(name, payload)  // power_lost, power_restored, door_open, door_close, estop_press, estop_release,
                             // overheat, cutoff80, thermostat_reset, fire_low, refuel, scale_fault, scale_ok,
                             // temp_sensor_fault, temp_sensor_ok, battery {pct}, insufficient, skip_to_done,
                             // skip_hour, load_fish, lang 'fil'|'en'
AGAP.setSpeed(90)            // any multiplier; 1 | 30 | 90 | 300 | 600
AGAP.state()                 // {screen, batch, T, W, rh, source, mains, battery, door, estop, warnings[], …}
AGAP.reset()                 // clears the running batch, returns to boot
AGAP.on('state'|'warning'|'batchDone'|'screen', cb)
AGAP.go('w:power_lost')      // same ids as the controller's "Go to screen"
```
The same calls also work through `BroadcastChannel('agap-touchscreen')` and `window.postMessage`:
`{type:'trigger', name, payload}` · `{type:'setSpeed', x}` · `{type:'reset'}` · `{type:'getState'}` · `{type:'go', screen}`.
The touchscreen sends back `{type:'state', data}` once a second, plus `{type:'event', event, data}`.

## Records
- localStorage `agap.records` holds a JSON array, newest first. `agap.counter` holds the last batch number.
- Each record has these fields: `id, fish, status (tapos|inihinto|hindi_natapos), startedAt, endedAt, durationMin, sources[], setTempC, maxTempC, initialKg, targetKg, finalKg, tareKg, gridKWh, refuels, samples[[min, kg, °C, %RH]] (≤ 400), events[{t, type, sev, msg, …}]`.
- A running batch is saved every 10 s to `agap.run`. Reloading the page resumes it, which mimics recovery after a power loss.
- First launch seeds **B-0001 – B-0003**, so the first batch you start becomes **B-0004**. This matches the Home reference ("Huling batch B-0003") and the happy path.

## Simulation notes
- Electric heating: `dT/dh = (heater ? 120 : 0) − 2.3·(T − 30)`, with ±1 °C hysteresis. The heater is forced off above setpoint + 5 and comes back on below setpoint + 2. Biomass fire level F decays at 0.28 per hour and gives 150·F of heat, with the damper holding 70–78 °C. Solar heat follows a daytime sine curve.
- Drying: `dW/dh = −k(T)·(W − We)`, with We ≈ 11 kg per 26.4 kg of fish and `k = 0.343·(T − 30)/40`. The constant was tuned so that 26.4 → 15.4 kg at 70 °C takes **≈ 4 h 26 m including the 30-min stability window**. Biomass dries at 0.5× (≈ 8 h) and solar at 0.9× (≈ 9 h), matching the spec's durations.
- Remaining time and the confirm-screen estimate both run the same model forward. They are not fixed countdowns.
