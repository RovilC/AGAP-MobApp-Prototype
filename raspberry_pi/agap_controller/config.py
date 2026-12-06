"""All tunable values in one place. Values match the AGAP Technical Finalization (Nov 2026)."""
import os

MACHINE_ID = "AGAP-001"
TOPIC_BASE = "agap-proto-rovilc/v1/machine/" + MACHINE_ID   # same topics the app already uses

# ---- Temperature specification (°C) ----
# Revised paper (Dec 2026): setting 50–80 °C, standard 70 °C. At 80 °C: heaters off, vent + exhaust fan to max,
# major alarm; heating resumes at 75 °C. KSD301 80 °C switch is the hardware backup.
SETPOINT_DEFAULT = 70.0
SETPOINT_MIN = 50.0
SETPOINT_MAX = 80.0
WARN_TEMP = 80.0          # no separate warning level any more (same as the alarm)
CUTOFF_TEMP = 80.0        # alarm: all heaters + contactor off, vent/exhaust max, latched
RESUME_TEMP = 75.0        # heating resumes below this
HARD_TEMP = 80.0          # KSD301 thermal switch (hardware, informational here)
STAGE_HYST = 0.08         # coil-step hysteresis (in coils) for coils 2–3
SENSOR_MIN, SENSOR_MAX = -20.0, 125.0
SENSOR_FAULT_READS = 3    # consecutive bad reads before a sensor fault
DISAGREE_LIMIT = 5.0      # K-type vs SHT31 difference that counts as a fault
FAN_AFTERRUN_TEMP = 45.0  # fans keep running until the chamber cools below this

# ---- PID (coil 1, time-proportional SSR) ----
PID_KP = 0.30             # coils per °C   (demand 0–3 coils = 0–4.5 kW)
PID_KI = 0.002            # coils per °C·s
PID_KD = 0.0
SSR_WINDOW_S = 10.0       # time-proportional window
LOOP_S = 1.0              # safety/control loop period
TELEMETRY_S = 2.0

# ---- Biomass mode ----
BLOWER_MIN, BLOWER_MAX = 0.2, 1.0

# ---- Battery: 12.8 V LiFePO4, 120 Ah, 1536 Wh ----
BATT_V_NOM = 12.8
BATT_AH = 120.0
BATT_WARN_SOC = 30
BATT_CRIT_SOC = 15
SHUNT_OHM = 0.00075       # 75 mV / 100 A shunt

# ---- Pins (BCM) ----
PIN_SSR = (17, 27, 22)    # via ULN2803; external pull-downs keep SSRs off at boot
PIN_CONTACTOR = 23        # relay that closes the contactor coil (in series with E-stop + KSD301 80 °C)
PIN_GRID = 24             # 220 VAC opto, HIGH = grid present
PIN_CHAIN_OK = 26         # opto on contactor coil supply, HIGH = safety chain closed
PIN_ESTOP_OK = 19         # E-stop auxiliary NC contact, HIGH = E-stop released (tells an E-stop apart from the 80 °C switch)
# Set to False only for bench tests on a Pi with nothing wired to GPIO 19/26: otherwise the open inputs read as
# "E-stop pressed / 80 °C tripped" all the time. The contactor is still interlocked in hardware either way.
SAFETY_INPUTS_WIRED = os.environ.get("AGAP_SAFETY_INPUTS", "1") != "0"
PIN_BUZZER = 4
PIN_HX711_DOUT, PIN_HX711_SCK = 5, 6
PIN_FAN_TACH = (16, 20, 21)
PWM_FANS = 0              # /sys/class/pwm/pwmchip0/pwm0 → GPIO18 (dtoverlay=pwm-2chan)
PWM_BLOWER = 1            # pwm1 → GPIO13
PWM_FREQ_HZ = 25000
PCA_EXHAUST, PCA_VENT, PCA_DAMPER = 4, 5, 6
I2C_BUS = 1
ADDR_SHT31, ADDR_PCA9685, ADDR_INA226 = 0x44, 0x40, 0x41
SPI_CHAMBER = (0, 0)      # MAX31855 #1 on CE0
SPI_PLENUM = (0, 1)       # MAX31855 #2 on CE1

# ---- MQTT ----
MQTT_HOST = "localhost"   # Mosquitto on the Pi; it bridges to the internet relay when online
MQTT_PORT = 1883
