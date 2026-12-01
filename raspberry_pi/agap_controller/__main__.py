from .main import run
import argparse
from . import config as C
ap = argparse.ArgumentParser(prog="agap_controller")
ap.add_argument("--sim", action="store_true", help="simulated chamber, no hardware")
ap.add_argument("--host", default=C.MQTT_HOST)
ap.add_argument("--port", type=int, default=C.MQTT_PORT)
a = ap.parse_args()
run(a.sim, a.host, a.port)
