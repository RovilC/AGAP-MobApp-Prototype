AGAP – Interactive HTML Prototype
===========================================

LIVE LINKS (GitHub Pages)
  App (tester's phone):              https://rovilc.github.io/AGAP-MobApp-Prototype/
  Remote controller (your device):   https://rovilc.github.io/AGAP-MobApp-Prototype/controller.html

OPEN OFFLINE
  Unzip and double-click index.html (Chrome or Edge). Offline, there is no live machine,
  so switch the temperature source to "Simulated" in the facilitator panel.

DEMO ACCOUNT
  Username: MangJun    PIN: 123456
  Or tap "Create account" (username, numero ng telepono, samahan, 6-digit PIN typed twice).

LANGUAGE
  Screens are in Tagalog. Buttons and short replies are in English (Yes, No, Confirm, Start, Stop...).
  Technical words stay in English (Temperature, Heater, Sensor, Wi-Fi).

FLOW
  Choose demo -> Log in -> "Kumonekta sa makina" (choose Wi-Fi or Bluetooth, select AGAP-001, tap CONNECT)
  -> "Kumokonekta…" (checks internet, machine and temperature sensor) -> Home.
  This happens on every login, and it always connects. If the Raspberry Pi controller is sending data the
  temperature is live; if not, the app continues with a simulated reading labelled "SIMULATED"
  and switches to live by itself as soon as the machine's data arrives.

CHAMBER TEMPERATURE (live)
  The Home and Monitor screens show the real chamber temperature from the machine's K-type sensor.
  Path: K-type (MAX31855) -> Raspberry Pi 4 -> Wi-Fi AP / internet -> MQTT -> app (every 2 seconds).
  - Normal range 45–65°C, default setpoint 55°C (above 60°C the fish case-hardens).
  - 70°C or more: yellow warning + alert.
  - 75°C: the Raspberry Pi turns all heaters OFF (red alert). Back on only below 65°C.
  - 80°C: a hard-wired KSD301 thermal switch cuts the heater without any software (red alert, manual reset).
  - Sensor fault: the app shows the error and the machine keeps its heater off.
  - No live data for 10 s: the app says so and continues with the labelled simulated reading.
  Humidity and weight are still simulated in this prototype.

TEMPERATURE SOURCE (facilitator only)
  Live (default): real readings from the Raspberry Pi controller in /raspberry_pi.
  Simulated: for testing without a machine. Clearly labelled "SIMULATED (pang-test)" on screen.
  "Simulate overheat" pushes the simulated chamber to 75°C to test the cutoff; "Hardware 80°C trip" tests the thermal-switch alert.

ALERTS
  Unread critical = red, unread "needs attention" = yellow, unread info = blue.
  Opened alerts return to the normal white style.

FACILITATOR CONTROLS
  Hidden panel: long-press the logo, or press ` / F2 on a keyboard.
  Remote: open controller.html on another device and enter the 4-digit code shown on the app's
  first screen. You can trigger power cuts, switch the temperature source, change the clock speed,
  jump to any screen, and act as "Ate Lita" in the Shared Batch demo.

SHARED BATCH (two phones)
  Both phones need internet (mobile data or Wi-Fi). No database: the phones talk through the same
  public relay as the remote controller.
  1. On both phones open the app and tap "Shared Batch".
  2. Phone 1 taps Host and shows a 4-digit code. Phone 2 taps Join and types the code.
  3. Tap Continue on both. The host logs in as MangJun, the joining phone as MangJuan (PIN 123456).
  Only the phone that started a batch can stop it or answer a power outage; the other phone monitors.
  The Host phone runs the machine (drying clock, setup lock, batch, power, records). Whatever one phone
  does (setting up, starting, stopping, answering a power outage, removing fish) appears on the other.
  The host's code is also its remote-controller code: enter it in controller.html to control both
  phones. Machine events (outage, power back, low battery, alarms) triggered from either phone's
  facilitator panel or the controller appear on both phones.
  Tips if linking is slow: keep both screens on with the app open; the pairing screen shows how many
  relays each phone reached (they only need one in common). To unlink: facilitator panel ->
  "Unlink phones", or choose a demo again.

DEMO MODES
  Single phone – one phone, one machine (events from the facilitator panel).
  Shared Batch – two real phones linked by a 4-digit code share one machine (see above).

RESET
  Facilitator panel -> Reset demo (tap twice). Data is kept in the browser until reset.

MACHINE FIRMWARE
  See raspberry_pi/README.md (replaces the ESP32 firmware).

DRYING DEFAULTS
  26.4 kg salted galunggong -> target 12.2 kg (70% -> 35% moisture): 26.4 x 30 / 65.
  Real-time drying estimate: 8 h electric (dilis 7 h). Battery: 12.8 V LiFePO4 120 Ah (~13 h backup).
