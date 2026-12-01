"""Pure control + safety logic. No hardware imports, so it can be unit-tested on any PC.

Layers (spec): 70 °C warning · 75 °C software cutoff (latched, re-arm < 65 °C) ·
80 °C hardware KSD301 (outside software) · faults → heaters off.
"""
from dataclasses import dataclass, field
from . import config as C


def clamp(x, lo, hi):
    return lo if x < lo else hi if x > hi else x


@dataclass
class Inputs:
    t_chamber: float | None          # MAX31855 #1 (None = read error / fault bit)
    t_plenum: float | None = None    # MAX31855 #2
    t_sht: float | None = None       # SHT31 temperature
    rh: float | None = None
    grid: bool = True
    fans_ok: bool = True             # tach pulses seen on all circulation fans
    chain_ok: bool = True            # E-stop + 80 °C switch closed
    estop_ok: bool = True            # E-stop released (aux contact)
    dt: float = 1.0


@dataclass
class Outputs:
    coil1_duty: float = 0.0          # 0–1, time-proportioned by the SSR driver
    coil2: bool = False
    coil3: bool = False
    contactor: bool = False
    fans: float = 0.0                # 0–1 PWM
    blower: float = 0.0
    exhaust: float = 0.0
    vent_open: float = 0.0           # 0 closed … 1 fully open
    damper_bypass: bool = False
    buzzer: bool = False
    alarms: dict = field(default_factory=dict)


@dataclass
class State:
    enabled: bool = False
    mode: str = "electric"           # electric | biomass | solar
    setpoint: float = C.SETPOINT_DEFAULT
    latched: bool = False
    bad_reads: int = 0
    disagree_reads: int = 0
    sensor_ok: bool = True
    temp: float | None = None
    integ: float = 0.0
    stages: int = 0                 # how many of coils 2–3 are on


def set_setpoint(s: State, value: float) -> float:
    s.setpoint = clamp(float(value), C.SETPOINT_MIN, C.SETPOINT_MAX)
    return s.setpoint


def _valid(t):
    return t is not None and C.SENSOR_MIN <= t <= C.SENSOR_MAX


def step(s: State, i: Inputs) -> Outputs:
    o = Outputs()
    # ---- sensor validation ----
    if _valid(i.t_chamber):
        s.bad_reads = 0
        s.temp = i.t_chamber
    else:
        s.bad_reads += 1
    if _valid(i.t_chamber) and _valid(i.t_sht) and abs(i.t_chamber - i.t_sht) > C.DISAGREE_LIMIT:
        s.disagree_reads += 1
    else:
        s.disagree_reads = 0
    s.sensor_ok = s.bad_reads < C.SENSOR_FAULT_READS and s.disagree_reads < C.SENSOR_FAULT_READS
    t = s.temp
    # the hotter of the two independent readings decides the protection layers
    t_prot = max(x for x in (t, i.t_sht if _valid(i.t_sht) else None) if x is not None) if t is not None else None

    # ---- layer 2 latch (75 °C, re-arm < 65 °C) ----
    if t_prot is not None:
        if t_prot >= C.CUTOFF_TEMP:
            s.latched = True
        elif s.latched and t_prot < C.RESUME_TEMP:
            s.latched = False
    warn = t_prot is not None and t_prot >= C.WARN_TEMP

    electric = s.enabled and s.mode == "electric"
    allowed = (electric and i.grid and s.sensor_ok and not s.latched and i.fans_ok and i.chain_ok
               and t is not None and t < C.CUTOFF_TEMP)

    # ---- fans: run while drying, during after-run, and whenever hot ----
    hot = t_prot is not None and t_prot >= C.FAN_AFTERRUN_TEMP
    o.fans = 0.7 if (s.enabled or hot) else 0.0
    if warn or s.latched:
        o.fans = 1.0

    # ---- heaters (electric) ----
    if allowed:
        err = s.setpoint - t
        p = C.PID_KP * err
        u_raw = p + C.PID_KI * (s.integ + err * i.dt)
        if 0.0 < u_raw < 3.0 or (u_raw >= 3.0 and err < 0) or (u_raw <= 0.0 and err > 0):
            s.integ = s.integ + err * i.dt              # conditional integration = anti-windup
        u = clamp(p + C.PID_KI * s.integ, 0.0, 3.0)     # demand in coils (0–3)
        max_stages = 0 if warn else 2
        # coils 2–3 add whole steps with hysteresis; coil 1 fills the fraction by time-proportioning
        while s.stages < max_stages and u > s.stages + 1 + C.STAGE_HYST:
            s.stages += 1
        while s.stages > 0 and u < s.stages + 1 - C.STAGE_HYST - 1.0:
            s.stages -= 1
        s.stages = min(s.stages, max_stages)
        o.coil1_duty = clamp(u - s.stages, 0.0, 1.0)
        o.coil2 = s.stages >= 1
        o.coil3 = s.stages >= 2
        o.contactor = True
    else:
        s.stages = 0
        if not electric:
            s.integ = 0.0

    # ---- biomass mode: heat cannot be switched off, so redirect it ----
    if s.enabled and s.mode == "biomass" and s.sensor_ok and t is not None:
        err = s.setpoint - t
        o.blower = clamp(0.5 + 0.08 * err, C.BLOWER_MIN, C.BLOWER_MAX)
        if warn:
            o.blower = 0.0
            o.vent_open = 1.0
        if s.latched:
            o.damper_bypass = True

    # ---- exhaust / vent: humidity removal, full open when hot ----
    if s.enabled:
        o.exhaust = 0.8 if (i.rh is not None and i.rh > 70) else 0.4
        o.vent_open = max(o.vent_open, 0.6 if o.exhaust >= 0.8 else 0.3)
    if warn or s.latched:
        o.exhaust, o.vent_open = 1.0, 1.0

    o.alarms = {
        "warn": warn, "limit": s.latched, "sensor": not s.sensor_ok,
        "fan": s.enabled and not i.fans_ok,
        "estop": not i.estop_ok, "hw_trip": (not i.chain_ok) and i.estop_ok,   # chain open but E-stop released → 80 °C switch
    }
    o.buzzer = s.latched or not i.chain_ok or (s.enabled and not s.sensor_ok)
    return o
