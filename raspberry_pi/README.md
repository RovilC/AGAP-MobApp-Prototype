# AGAP controller — Raspberry Pi 4 Model B (4 GB)

Replaces the ESP32 firmware. It reads the sensors, runs the heater PID and all software safety layers,
and talks to the AGAP app over MQTT using the same topics and JSON as before.

```
K-type ×2 (MAX31855) ─┐                       ┌─ 3 × SSR → 3 × 1.5 kW coils (via contactor)
SHT31 · INA226 · RTC ─┼─ Raspberry Pi 4 ──────┼─ fans PWM (GPIO18) · blower PWM (GPIO13)
HX711 load cell ──────┘   Python service      └─ PCA9685 → exhaust fan, vent + bypass servos
                           Mosquitto ⇄ app (Wi-Fi AP / LAN / internet relay)
```

## Temperature rules (final spec)

| Level | Value | What happens | Where it runs |
|---|---|---|---|
| Operating range | 45–65 °C, default **55 °C** | PID holds the setpoint (±2 °C target) | Pi |
| Warning | **70 °C** | alert, coils 2–3 off, exhaust 100% | Pi |
| Software cutoff | **75 °C** | all SSRs + contactor off, latched; re-arms below **65 °C** | Pi |
| Hardware cutoff | **80 °C** | KSD301 manual-reset switch opens the contactor coil | wiring only |
| Faults | sensor open/short, 3 bad reads, K-type vs SHT31 > 5 °C, fan stopped, safety chain open, controller hang | heaters off | Pi + systemd watchdog |

Biomass/solar mode: the coils stay off. At 70 °C the combustion blower stops and the vent opens fully;
at 75 °C the bypass damper dumps the heat-exchanger air outside and the buzzer sounds.

## Wiring (BCM numbers)

| Item | Pin / bus |
|---|---|
| MAX31855 chamber / plenum | SPI0 CE0 GPIO8 / CE1 GPIO7, MISO GPIO9, SCLK GPIO11 |
| SHT31 (0x44), DS3231 (0x68), PCA9685 (0x40), INA226 (0x41) | I²C1 GPIO2/3 |
| HX711 | DOUT GPIO5, SCK GPIO6 |
| Circulation fans PWM / tach | GPIO18 (25 kHz) / GPIO16, 20, 21 |
| Combustion blower PWM | GPIO13 (25 kHz) |
| SSR 1–3 (through ULN2803, 10 kΩ pull-downs) | GPIO17, 27, 22 |
| Contactor relay | GPIO23 |
| Grid present (AC opto) | GPIO24 input |
| Safety chain OK (opto on contactor coil) | GPIO26 input |
| E-stop released (aux NC contact) | GPIO19 input – tells an E-stop apart from the 80 °C switch |
| Buzzer | GPIO4 |
| Touch Display 2 (7") | DSI + 5 V from the GPIO header |

**Hard-wired safety chain (does not go through the Pi):**
220 V → E-stop (NC) → KSD301 80 °C **manual-reset** NC (top of chamber) → relay contact (GPIO23) → contactor coil.
Mount the KSD301 in the chamber air at the hottest point (top, downstream of the coils).

Power: 12.8 V 120 Ah LiFePO₄ → 30 A breaker → fused distribution. Fans and blower run straight from 12 V;
a 12 V→5 V 5 A buck feeds the Pi (USB-C), which powers the display.

## Install (Raspberry Pi OS Bookworm, 64-bit)

```sh
sudo apt update && sudo apt install -y python3-pip python3-lgpio python3-smbus2 python3-spidev mosquitto chromium-browser
sudo pip3 install --break-system-packages paho-mqtt
sudo mkdir -p /opt/agap && sudo cp -r ../* /opt/agap/          # the whole AGAP folder (app + raspberry_pi)
sudo sh -c 'cat system/config.txt.append >> /boot/firmware/config.txt'
sudo cp system/mosquitto-agap.conf /etc/mosquitto/conf.d/agap.conf
sudo cp system/agap.service system/agap-web.service /etc/systemd/system/
sudo systemctl enable --now mosquitto agap agap-web
# Wi-Fi access point "AGAP-001" for phones (no router needed):
sudo nmcli dev wifi hotspot ifname wlan0 ssid AGAP-001 password agap2026
sudo reboot
```

- Phones on the **AGAP-001** Wi-Fi: open `http://10.42.0.1/?broker=ws://10.42.0.1:9001`
- With internet: the GitHub Pages app keeps working through the Mosquitto bridge.
- Touchscreen: run `system/kiosk.sh` from the desktop autostart.

## Test without hardware

```sh
python3 -m unittest discover -s tests -t .      # 17 tests: safety layers + closed-loop thermal model
python3 -m agap_controller --sim                # simulated chamber; needs a local mosquitto
```

## Calibrate the load cell

Empty sample tray: read the raw value → `AGAP_HX_OFFSET`. Put a known 2.000 kg weight:
`AGAP_HX_SCALE = (raw − offset) / 2.0`. Set both in `system/agap.service`.

## Commissioning checklist

1. With the coils disconnected, heat the KSD301 with a heat gun: the contactor must drop at 80 °C and stay off until the reset button is pressed.
2. Unplug a thermocouple: the app must show *Temperature sensor error* within 3 s and the SSRs must go off.
3. Stop a fan by hand: heaters off, *fan fault* in telemetry.
4. `sudo systemctl kill -s STOP agap` (freeze the service): systemd restarts it within 10 s; SSRs stay off meanwhile.
5. Pull the grid plug during a batch: the app shows the outage workflow; the Pi stays up on the battery.
6. Run a 30 kg batch at 55 °C: log temperature and sample-tray weight; compare with the 8 h estimate.

The code was unit-tested against a thermal model; it has **not yet run on real hardware**. Do the checklist before drying fish.

## Bench test on a Pi with nothing wired

GPIO19/26 read LOW when nothing is connected, which looks like "E-stop pressed / 80 °C tripped" and the
buzzer stays on. For a bench test without the safety wiring, run with `AGAP_SAFETY_INPUTS=0`
(the contactor is still interlocked in hardware), or use `python3 -m agap_controller --sim`.
Stop the controller when you are not testing: the app's Single phone mode picks up its data on the
public relay automatically.
