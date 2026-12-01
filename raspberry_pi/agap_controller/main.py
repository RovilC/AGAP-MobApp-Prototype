"""AGAP controller service: 1 s safety/control loop, SSR time-proportioning, MQTT telemetry and commands.

Run on the Pi:   python3 -m agap_controller            (systemd: system/agap.service)
Bench test:      python3 -m agap_controller --sim      (simulated chamber, same MQTT topics)
"""
import argparse, json, os, socket, threading, time
from . import config as C
from .safety import State, Inputs, step, set_setpoint


def sd_notify(msg):
    addr = os.environ.get("NOTIFY_SOCKET")
    if not addr:
        return
    if addr[0] == "@":
        addr = "\0" + addr[1:]
    with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as s:
        s.sendto(msg.encode(), addr)


class Controller:
    def __init__(self, machine, publish=None, sim=False):
        self.m, self.publish, self.sim = machine, publish or (lambda t, p: None), sim
        self.s = State(); self.out = None; self.last = {}; self.t0 = time.time()
        self.window_start = 0.0; self.lock = threading.Lock()

    # ---- commands from the app (same JSON as the old ESP32 firmware) ----
    def command(self, msg):
        try:
            c = json.loads(msg)
        except ValueError:
            return
        with self.lock:
            k = c.get("cmd")
            if k == "start":
                set_setpoint(self.s, c.get("setpoint", C.SETPOINT_DEFAULT))
                self.s.mode = c.get("mode", "electric"); self.s.enabled = True
            elif k == "stop":
                self.s.enabled = False
            elif k == "heat":
                self.s.enabled = bool(c.get("on"))
            elif k == "setpoint":
                set_setpoint(self.s, c.get("value", C.SETPOINT_DEFAULT))
            elif k == "mode":
                self.s.mode = c.get("value", "electric")
            elif k == "ping":
                self.telemetry()

    def tick(self, dt=C.LOOP_S, now=None):
        now = time.time() if now is None else now
        r = self.m.read(dt); self.last = r
        with self.lock:
            o = step(self.s, Inputs(t_chamber=r["t_chamber"], t_plenum=r["t_plenum"], t_sht=r["t_sht"], rh=r["rh"],
                                    grid=r["grid"], fans_ok=r["fans_ok"], chain_ok=r["chain_ok"], estop_ok=r.get("estop_ok", True), dt=dt))
        self.out = o
        # coil 1: time-proportional inside a 10 s window; coils 2–3 on/off
        elapsed = now - self.window_start
        if elapsed < 0 or elapsed >= C.SSR_WINDOW_S:      # new window (also recovers from clock jumps)
            self.window_start, elapsed = now, 0.0
        on1 = o.coil1_duty > 0 and elapsed < o.coil1_duty * C.SSR_WINDOW_S
        self.m.write_ssr(0, on1 and o.contactor); self.m.write_ssr(1, o.coil2); self.m.write_ssr(2, o.coil3)
        self.m.apply(o)
        sd_notify("WATCHDOG=1")
        return o

    def telemetry(self):
        r, o, s = self.last, self.out, self.s
        if not r or o is None:
            return
        t = s.temp if s.sensor_ok else None
        payload = {
            "id": C.MACHINE_ID, "temp": None if t is None else round(t, 1), "hum": None if r["rh"] is None else round(r["rh"], 1),
            "sensor": "ok" if s.sensor_ok else ("missing" if r["t_chamber"] is None and s.temp is None else "error"),
            "heater": bool(o.contactor and (o.coil1_duty > 0 or o.coil2)), "enabled": s.enabled, "mode": s.mode,
            "limit": o.alarms["limit"], "warn": o.alarms["warn"], "hw_trip": o.alarms["hw_trip"], "estop": o.alarms["estop"], "safety_inputs": "wired" if C.SAFETY_INPUTS_WIRED else "bench", "fan_fault": o.alarms["fan"],
            "setpoint": s.setpoint, "warn_at": C.WARN_TEMP, "cutoff": C.CUTOFF_TEMP, "resume": C.RESUME_TEMP, "max": C.HARD_TEMP,
            "grid": r["grid"], "soc": None if r["soc"] is None else round(r["soc"]), "batt_v": round(r["batt_v"], 2) if r["batt_v"] else None,
            "weight": None if r["weight"] is None else round(r["weight"], 3), "plenum": r["t_plenum"],
            "uptime": int(time.time() - self.t0), "controller": "raspberry-pi-4",
        }
        self.publish(C.TOPIC_BASE + "/telemetry", json.dumps(payload))


def run(sim=False, host=C.MQTT_HOST, port=C.MQTT_PORT):
    import paho.mqtt.client as mqtt
    if sim:
        from .hardware import SimMachine
        machine = SimMachine()
    else:
        from .hardware import RealMachine
        machine = RealMachine()
        if not C.SAFETY_INPUTS_WIRED:
            print("WARNING: AGAP_SAFETY_INPUTS=0 – E-stop / 80 °C inputs ignored (bench test only)", flush=True)
    cli = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=C.MACHINE_ID + "-ctl")
    ctl = Controller(machine, publish=lambda t, p: cli.publish(t, p, qos=0), sim=sim)
    cli.on_connect = lambda c, u, f, rc, p=None: c.subscribe(C.TOPIC_BASE + "/cmd")
    cli.on_message = lambda c, u, m: ctl.command(m.payload.decode("utf-8", "replace"))
    cli.will_set(C.TOPIC_BASE + "/event", json.dumps({"id": C.MACHINE_ID, "event": "offline"}))
    cli.connect_async(host, port, 30); cli.loop_start()
    sd_notify("READY=1")
    next_tel = 0.0
    try:
        while True:
            t0 = time.time()
            ctl.tick(C.LOOP_S, t0)
            if sim:
                machine.physics(C.LOOP_S)
            if t0 >= next_tel:
                ctl.telemetry(); next_tel = t0 + C.TELEMETRY_S
            time.sleep(max(0.0, C.LOOP_S - (time.time() - t0)))
    finally:
        machine.all_off()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--sim", action="store_true", help="simulated chamber, no hardware")
    ap.add_argument("--host", default=C.MQTT_HOST); ap.add_argument("--port", type=int, default=C.MQTT_PORT)
    a = ap.parse_args(); run(a.sim, a.host, a.port)
