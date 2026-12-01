"""Hardware drivers for the Raspberry Pi 4, plus a simulated machine for bench/desktop testing.

Real drivers need: spidev, smbus2, lgpio (all in Raspberry Pi OS Bookworm via apt/pip).
"""
import math, os, random, time
from . import config as C


# ------------------------------------------------------------------ real hardware
class Max31855:
    """K-type thermocouple amplifier on SPI. Returns °C or None on any fault bit."""
    def __init__(self, bus, dev):
        import spidev
        self.spi = spidev.SpiDev(); self.spi.open(bus, dev)
        self.spi.max_speed_hz = 1_000_000; self.spi.mode = 0

    def read(self):
        b = self.spi.readbytes(4)
        v = (b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]
        if v & 0x00010000 or v & 0x7:          # D16 fault, D2..D0 = short VCC / GND / open
            return None
        raw = (v >> 18) & 0x3FFF
        if raw & 0x2000:
            raw -= 0x4000
        return raw * 0.25


def _crc8(data):
    crc = 0xFF
    for x in data:
        crc ^= x
        for _ in range(8):
            crc = ((crc << 1) ^ 0x31) & 0xFF if crc & 0x80 else (crc << 1) & 0xFF
    return crc


class Sht31:
    def __init__(self, bus, addr=C.ADDR_SHT31):
        self.bus, self.addr = bus, addr

    def read(self):
        from smbus2 import i2c_msg
        try:
            self.bus.write_i2c_block_data(self.addr, 0x24, [0x00])   # single shot, high repeatability
            time.sleep(0.02)
            m = i2c_msg.read(self.addr, 6); self.bus.i2c_rdwr(m); d = list(m)
            if _crc8(d[0:2]) != d[2] or _crc8(d[3:5]) != d[5]:
                return None, None
            t = -45 + 175 * ((d[0] << 8) | d[1]) / 65535
            rh = 100 * ((d[3] << 8) | d[4]) / 65535
            return t, rh
        except OSError:
            return None, None


class Ina226:
    """Battery voltage/current; state of charge by coulomb counting, re-anchored when full."""
    def __init__(self, bus, addr=C.ADDR_INA226):
        self.bus, self.addr = bus, addr
        self.soc = 80.0
        self.bus.write_i2c_block_data(addr, 0x00, [0x45, 0x27])       # 16 averages, continuous

    def _reg(self, r):
        d = self.bus.read_i2c_block_data(self.addr, r, 2)
        v = (d[0] << 8) | d[1]
        return v - 0x10000 if v & 0x8000 else v

    def read(self, dt):
        vbus = self._reg(0x02) * 1.25e-3
        amps = self._reg(0x01) * 2.5e-6 / C.SHUNT_OHM                 # + = charging
        self.soc = max(0.0, min(100.0, self.soc + amps * dt / 3600 / C.BATT_AH * 100))
        if vbus >= 14.2 and abs(amps) < 2:
            self.soc = 100.0
        return vbus, amps, self.soc


class Hx711:
    def __init__(self, h, dout=C.PIN_HX711_DOUT, sck=C.PIN_HX711_SCK, scale=1.0, offset=0):
        import lgpio
        self.l, self.h, self.dout, self.sck = lgpio, h, dout, sck
        lgpio.gpio_claim_input(h, dout); lgpio.gpio_claim_output(h, sck, 0)
        self.scale, self.offset = scale, offset

    def _raw(self):
        t0 = time.time()
        while self.l.gpio_read(self.h, self.dout):
            if time.time() - t0 > 0.5:
                return None
        v = 0
        for _ in range(24):
            self.l.gpio_write(self.h, self.sck, 1); self.l.gpio_write(self.h, self.sck, 0)
            v = (v << 1) | self.l.gpio_read(self.h, self.dout)
        self.l.gpio_write(self.h, self.sck, 1); self.l.gpio_write(self.h, self.sck, 0)   # gain 128
        return v - 0x1000000 if v & 0x800000 else v

    def read_kg(self, n=7):
        vals = sorted(x for x in (self._raw() for _ in range(n)) if x is not None)
        if not vals:
            return None
        return (vals[len(vals) // 2] - self.offset) / self.scale        # median rejects Linux timing glitches


class SysfsPwm:
    """Hardware PWM through /sys/class/pwm (needs dtoverlay=pwm-2chan,pin=18,func=2,pin2=13,func2=4)."""
    def __init__(self, ch, freq=C.PWM_FREQ_HZ):
        base = "/sys/class/pwm/pwmchip0"
        self.p = f"{base}/pwm{ch}"
        if not os.path.exists(self.p):
            open(f"{base}/export", "w").write(str(ch)); time.sleep(0.2)
        self.period = int(1e9 / freq)
        open(f"{self.p}/period", "w").write(str(self.period))
        self.set(0); open(f"{self.p}/enable", "w").write("1")

    def set(self, duty):
        open(f"{self.p}/duty_cycle", "w").write(str(int(self.period * max(0.0, min(1.0, duty)))))


class Pca9685:
    def __init__(self, bus, addr=C.ADDR_PCA9685, freq=50):
        self.bus, self.addr = bus, addr
        pre = round(25_000_000 / (4096 * freq)) - 1
        bus.write_byte_data(addr, 0x00, 0x10); bus.write_byte_data(addr, 0xFE, pre)
        bus.write_byte_data(addr, 0x00, 0x20); time.sleep(0.005); bus.write_byte_data(addr, 0x01, 0x04)

    def raw(self, ch, on, off):
        self.bus.write_i2c_block_data(self.addr, 0x06 + 4 * ch, [on & 0xFF, on >> 8, off & 0xFF, off >> 8])

    def digital(self, ch, high):
        self.raw(ch, 4096 if high else 0, 0 if high else 4096)

    def servo(self, ch, frac):                     # 0 → 1.0 ms, 1 → 2.0 ms
        self.raw(ch, 0, int((1.0 + max(0.0, min(1.0, frac))) / 20.0 * 4096))


class RealMachine:
    def __init__(self):
        import lgpio
        from smbus2 import SMBus
        self.l = lgpio; self.h = lgpio.gpiochip_open(0)
        for p in C.PIN_SSR + (C.PIN_CONTACTOR, C.PIN_BUZZER):
            lgpio.gpio_claim_output(self.h, p, 0)
        for p in (C.PIN_GRID, C.PIN_CHAIN_OK, C.PIN_ESTOP_OK):
            lgpio.gpio_claim_input(self.h, p)
        self.tach = {p: 0 for p in C.PIN_FAN_TACH}
        for p in C.PIN_FAN_TACH:
            lgpio.gpio_claim_alert(self.h, p, lgpio.FALLING_EDGE, lgpio.SET_PULL_UP)
            lgpio.callback(self.h, p, lgpio.FALLING_EDGE, self._tick)
        self.bus = SMBus(C.I2C_BUS)
        self.tc1 = Max31855(*C.SPI_CHAMBER); self.tc2 = Max31855(*C.SPI_PLENUM)
        self.sht = Sht31(self.bus); self.ina = Ina226(self.bus); self.pca = Pca9685(self.bus)
        self.hx = Hx711(self.h, scale=float(os.environ.get("AGAP_HX_SCALE", "21000")), offset=int(os.environ.get("AGAP_HX_OFFSET", "0")))
        self.pwm_fans = SysfsPwm(C.PWM_FANS); self.pwm_blower = SysfsPwm(C.PWM_BLOWER)
        self._fans_cmd = 0.0

    def _tick(self, chip, gpio, level, tick):
        self.tach[gpio] += 1

    def read(self, dt):
        t_sht, rh = self.sht.read()
        v, a, soc = self.ina.read(dt)
        counts = dict(self.tach); self.tach = {p: 0 for p in self.tach}
        fans_ok = self._fans_cmd < 0.2 or all(c > 5 for c in counts.values())   # ≥ 2 pulses/rev → spinning
        return dict(t_chamber=self.tc1.read(), t_plenum=self.tc2.read(), t_sht=t_sht, rh=rh,
                    grid=bool(self.l.gpio_read(self.h, C.PIN_GRID)), chain_ok=(not C.SAFETY_INPUTS_WIRED) or bool(self.l.gpio_read(self.h, C.PIN_CHAIN_OK)),
                    estop_ok=(not C.SAFETY_INPUTS_WIRED) or bool(self.l.gpio_read(self.h, C.PIN_ESTOP_OK)),
                    fans_ok=fans_ok, batt_v=v, batt_a=a, soc=soc, weight=self.hx.read_kg())

    def write_ssr(self, idx, on):
        self.l.gpio_write(self.h, C.PIN_SSR[idx], 1 if on else 0)

    def apply(self, o):
        self._fans_cmd = o.fans
        self.l.gpio_write(self.h, C.PIN_CONTACTOR, 1 if o.contactor else 0)
        self.l.gpio_write(self.h, C.PIN_BUZZER, 1 if o.buzzer else 0)
        self.pwm_fans.set(o.fans); self.pwm_blower.set(o.blower)
        self.pca.digital(C.PCA_EXHAUST, o.exhaust > 0.05)
        self.pca.servo(C.PCA_VENT, o.vent_open); self.pca.servo(C.PCA_DAMPER, 1.0 if o.damper_bypass else 0.0)

    def all_off(self):
        for i in range(3):
            self.write_ssr(i, False)
        self.l.gpio_write(self.h, C.PIN_CONTACTOR, 0)


# ------------------------------------------------------------------ simulated machine
class SimMachine:
    """Lumped thermal model of the 1.5 × 1 × 2 m chamber for bench tests (no hardware needed)."""
    def __init__(self, ambient=30.0, seed=1):
        random.seed(seed)
        self.T = ambient; self.amb = ambient; self.ssr = [False] * 3; self.contactor = False
        self.grid = True; self.chain_ok = True; self.fans = 0.0; self.blower = 0.0; self.bypass = False
        self.sensor_fail = False; self.fan_fail = False; self.extra_heat = 0.0
        self.weight = 5.0; self.soc = 90.0; self.biomass_kw = 0.0

    def read(self, dt):
        return dict(t_chamber=None if self.sensor_fail else self.T + random.uniform(-0.2, 0.2), t_plenum=self.T + 8,
                    t_sht=self.T + random.uniform(-0.3, 0.3), rh=55.0, grid=self.grid, chain_ok=self.chain_ok, estop_ok=True,
                    fans_ok=not self.fan_fail, batt_v=13.2, batt_a=-7.0, soc=self.soc, weight=self.weight)

    def write_ssr(self, idx, on):
        self.ssr[idx] = on

    def apply(self, o):
        self.contactor = o.contactor; self.fans = o.fans; self.blower = o.blower; self.bypass = o.damper_bypass

    def all_off(self):
        self.ssr = [False] * 3; self.contactor = False

    def physics(self, dt):
        # hardware layer: KSD301 80 °C manual-reset opens the contactor coil
        if self.T >= C.HARD_TEMP:
            self.chain_ok = False
        p_el = 1500.0 * sum(self.ssr) if (self.contactor and self.grid and self.chain_ok) else 0.0
        p_bio = 0.0 if self.bypass else self.biomass_kw * 1000 * (0.4 + 0.6 * self.blower)
        loss = (self.T - self.amb) * (60.0 + 40.0 * self.fans)       # walls + exhaust + evaporation, W/K
        C_th = 180_000.0                                               # J/K: air, steel, trays, wet fish
        self.T += (p_el + p_bio + self.extra_heat - loss) / C_th * dt
