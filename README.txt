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
  - Temperature setting 50–80°C, Standard 70°C (below 70°C the app notes it may take longer).
  - 80°C: the Raspberry Pi turns the heater OFF, vent and exhaust fan to max (red alarm). Back on below 75°C.
  - 80°C: a hard-wired KSD301 thermal switch cuts the heater without any software (red alert, manual reset).
  - Sensor fault: the app shows the error and the machine keeps its heater off.
  - No live data for 10 s: the app says so and continues with the labelled simulated reading.
  Humidity and weight are still simulated in this prototype.

TEMPERATURE SOURCE (facilitator only, Single phone)
  Live (default): real readings from the Raspberry Pi controller in /raspberry_pi.
  Simulated: for testing without a machine. Clearly labelled "SIMULATED (pang-test)" on screen.
  Shared Batch always uses the simulated chamber of the host phone, so both phones show the same reading.

OVERHEATING (button "Overheating" in the panel and the controller)
  The chamber climbs to the 80°C alarm on every phone.
  Electric: the heater turns off by itself at 80°C and back on below 75°C.
  Biomass / Solar: the machine cannot switch off a fire or the sun. The alert says what to do (remove some
  wood / shade the collector) and opens a screen with a DONE button; DONE cools the chamber.
  "Overheat handled" in the panel or controller does the same as DONE. "Hardware 80°C trip" tests the
  thermal-switch alert.

MACHINE EVENTS
  Drying System (Bagong batch step 3): Electricity (Electrical), Biomass or Sun Drying (Alternative). Electricity is
  preselected when there is power and grayed out without it; without electricity the battery runs the sensors and fans.
  Power outage: drying pauses (electric). The phone that started the batch decides: continue with biomass
  or solar, or stop. The other phone is told who decides and can only monitor.
  Power back: the starter is asked whether to switch back to electric.
  Low battery (15%): warning on every phone.
  Heat dropped (biomass / solar): warning to add fuel or wait for the sun. Also happens by itself once per batch.
  Door open / Machine problem: drying pauses until someone taps DONE / FIXED.
  Emergency stop: the machine stops and the batch ends (saved in Rekord as stopped). The starter then
  removes the fish.

ALERTS
  Unread critical = red, unread "needs attention" = yellow, unread info = blue.
  Opened alerts return to the normal white style.

ACCOUNT
  Iba pa -> account card -> Account: username, mobile number, samahan, machine, PIN (hidden).

FACILITATOR CONTROLS
  Hidden panel: long-press the logo, tap the clock 3 times, or press ` / F2 on a keyboard.
  With two linked phones the panel only shows power, alarms, overheating, the clock and demo controls.
  Remote: open controller.html on another device and enter the phone's 4-digit code (shown on the
  first screen and in the panel). You can trigger machine events, change the clock speed and jump to
  screens. With linked phones, use the HOST phone's code: machine events reach both phones; Go to
  screen, Back and Reset only affect the host (Reset also unlinks the other phone).

SHARED BATCH (two phones)
  Both phones need internet (mobile data or Wi-Fi). No database: the phones talk through the same
  public relays as the remote controller.
  1. On both phones open the app and tap "Shared Batch".
  2. Phone 1 taps Host and shows a 4-digit code. Phone 2 taps Join and types the code.
  3. Tap Continue on both. The host logs in as MangJun, the joining phone as MangJuan (PIN 123456).
  Rules:
  - One phone sets up at a time (setup lock). The lock is released after 5 minutes without activity.
  - Only the phone that started a batch can stop it or answer a power outage / power back.
  - Both phones' Home shows the running batch; the + button is gray while a batch runs or fish are waiting.
  - When the batch is done, only the starter sees "Tapos na" with the fish-removal checklist. The other
    phone stays on Home. After FISH REMOVED, the other phone gets "Handa na ang makina" and its + turns blue.
  - The host phone runs the drying clock and the chamber temperature: keep both screens on with the app
    open (the app asks the phone to keep the screen awake while linked).
  - Unlink, Reset or Change scenario on one phone unlinks both.
  Tips if linking is slow: the pairing screen shows how many relays each phone reached (they only need
  one in common).

DEMO MODES
  Single phone – one phone, one machine (events from the facilitator panel or the controller).
  Shared Batch – two real phones linked by a 4-digit code share one machine (see above).

RESET
  Facilitator panel -> Reset demo (tap twice). Data is kept in the browser until reset.

MACHINE FIRMWARE
  See raspberry_pi/README.md (replaces the ESP32 firmware).

DRYING DEFAULTS
  26.4 kg salted galunggong -> target 12.2 kg (70% -> 35% moisture): 26.4 x 30 / 65.
  Real-time drying estimate: 8 h electric (dilis 7 h). Battery: 12.8 V LiFePO4 120 Ah (~13 h backup).
