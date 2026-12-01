"""Run on any PC:  cd raspberry_pi && python3 -m unittest -v"""
import json, unittest
from agap_controller import config as C
from agap_controller.safety import State, Inputs, step, set_setpoint
from agap_controller.main import Controller
from agap_controller.hardware import SimMachine


def run_steps(s, n, **kw):
    o = None
    for _ in range(n):
        o = step(s, Inputs(**kw))
    return o


class SafetyLogic(unittest.TestCase):
    def setUp(self):
        self.s = State(enabled=True)

    def test_setpoint_clamped_to_45_65(self):
        self.assertEqual(set_setpoint(self.s, 80), 65)
        self.assertEqual(set_setpoint(self.s, 20), 45)
        self.assertEqual(set_setpoint(self.s, 55), 55)

    def test_heats_when_cold(self):
        o = step(self.s, Inputs(t_chamber=30, t_sht=30))
        self.assertTrue(o.contactor); self.assertGreater(o.coil1_duty, 0.9); self.assertTrue(o.coil2 and o.coil3)

    def test_demand_falls_near_setpoint(self):
        o = run_steps(self.s, 2, t_chamber=54.5, t_sht=54.5)
        self.assertFalse(o.coil3); self.assertLess(o.coil1_duty + o.coil2, 1.5)

    def test_warning_at_70_turns_stages_off(self):
        o = step(self.s, Inputs(t_chamber=71, t_sht=71))
        self.assertTrue(o.alarms["warn"]); self.assertFalse(o.coil2 or o.coil3); self.assertEqual(o.exhaust, 1.0)

    def test_cutoff_75_latches_until_below_65(self):
        o = step(self.s, Inputs(t_chamber=75.2, t_sht=75))
        self.assertTrue(o.alarms["limit"]); self.assertFalse(o.contactor); self.assertEqual(o.coil1_duty, 0)
        o = step(self.s, Inputs(t_chamber=68, t_sht=68))
        self.assertTrue(o.alarms["limit"]); self.assertFalse(o.contactor)
        o = step(self.s, Inputs(t_chamber=64.5, t_sht=64.5))
        self.assertFalse(o.alarms["limit"]); self.assertTrue(o.contactor)

    def test_hotter_sensor_decides_cutoff(self):
        o = step(self.s, Inputs(t_chamber=72, t_sht=76))
        self.assertTrue(o.alarms["limit"]); self.assertFalse(o.contactor)

    def test_sensor_fault_after_3_bad_reads(self):
        step(self.s, Inputs(t_chamber=50, t_sht=50))
        o = run_steps(self.s, 3, t_chamber=None, t_sht=50)
        self.assertTrue(o.alarms["sensor"]); self.assertFalse(o.contactor)

    def test_out_of_range_reading_is_bad(self):
        o = run_steps(self.s, 3, t_chamber=500, t_sht=50)
        self.assertTrue(o.alarms["sensor"]); self.assertFalse(o.contactor)

    def test_sensor_disagreement_fault(self):
        o = run_steps(self.s, 3, t_chamber=50, t_sht=58)
        self.assertTrue(o.alarms["sensor"]); self.assertFalse(o.contactor)

    def test_no_heat_without_grid_fans_or_chain(self):
        for kw in ({"grid": False}, {"fans_ok": False}, {"chain_ok": False}):
            s = State(enabled=True)
            o = step(s, Inputs(t_chamber=40, t_sht=40, **kw))
            self.assertFalse(o.contactor, kw)

    def test_estop_is_not_reported_as_80c_trip(self):
        o = step(self.s, Inputs(t_chamber=60, t_sht=60, chain_ok=False, estop_ok=False))
        self.assertTrue(o.alarms["estop"]); self.assertFalse(o.alarms["hw_trip"]); self.assertFalse(o.contactor)

    def test_chain_open_reports_hw_trip_and_buzzer(self):
        o = step(self.s, Inputs(t_chamber=60, t_sht=60, chain_ok=False))
        self.assertTrue(o.alarms["hw_trip"]); self.assertTrue(o.buzzer)

    def test_disabled_means_no_heat_but_fans_afterrun_when_hot(self):
        s = State(enabled=False)
        o = step(s, Inputs(t_chamber=60, t_sht=60))
        self.assertFalse(o.contactor); self.assertGreater(o.fans, 0)
        o = step(s, Inputs(t_chamber=35, t_sht=35))
        self.assertEqual(o.fans, 0)

    def test_biomass_redirects_heat(self):
        s = State(enabled=True, mode="biomass")
        o = step(s, Inputs(t_chamber=50, t_sht=50, grid=False))
        self.assertFalse(o.contactor); self.assertGreater(o.blower, 0.5); self.assertGreater(o.fans, 0)
        o = step(s, Inputs(t_chamber=71, t_sht=71, grid=False))
        self.assertEqual(o.blower, 0); self.assertEqual(o.vent_open, 1.0)
        o = step(s, Inputs(t_chamber=76, t_sht=76, grid=False))
        self.assertTrue(o.damper_bypass); self.assertTrue(o.buzzer)


class ClosedLoop(unittest.TestCase):
    def sim(self, seconds, setup=None, setpoint=55):
        m = SimMachine(); pub = []
        c = Controller(m, publish=lambda t, p: pub.append(json.loads(p)), sim=True)
        c.command(json.dumps({"cmd": "start", "setpoint": setpoint}))
        temps = []; now = 0.0
        for k in range(seconds):
            if setup:
                setup(k, m)
            c.tick(1.0, now=now); m.physics(1.0); now += 1.0
            temps.append(m.T)
        c.telemetry()
        return temps, pub[-1], m

    def test_tracks_55_within_2C(self):
        temps, tel, _ = self.sim(3 * 3600)
        tail = temps[-3600:]
        self.assertLess(max(tail), 57.0); self.assertGreater(min(tail), 53.0)
        self.assertEqual(tel["sensor"], "ok"); self.assertEqual(tel["setpoint"], 55)

    def test_external_heat_triggers_cutoff_then_hardware_trip(self):
        # an uncontrolled 5 kW source (e.g. strong sun + fire): electric heat must be off from 75 °C on,
        # and the 80 °C hardware switch must open the safety chain
        seen = {"heater_on_above_75": False}
        def setup(k, m):
            m.extra_heat = 5000 if k > 1800 else 0
            if m.T >= 75 and m.contactor and m.chain_ok and any(m.ssr):
                seen["heater_on_above_75"] = True
        temps, tel, m = self.sim(3 * 3600, setup=setup)
        self.assertFalse(seen["heater_on_above_75"])
        self.assertTrue(tel["limit"])
        if max(temps) >= 80:
            self.assertTrue(tel["hw_trip"])

    def test_heater_alone_cannot_reach_cutoff(self):
        temps, _, _ = self.sim(2 * 3600, setpoint=65)
        self.assertLess(max(temps), C.CUTOFF_TEMP)

    def test_telemetry_matches_app_contract(self):
        _, tel, _ = self.sim(60)
        for k in ("id", "temp", "sensor", "heater", "limit", "warn", "hw_trip", "setpoint", "max", "grid", "soc"):
            self.assertIn(k, tel)
        self.assertEqual(tel["max"], 80); self.assertEqual(tel["cutoff"], 75)


if __name__ == "__main__":
    unittest.main()
