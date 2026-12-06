/* AGAP prototype – core: state, router, machine link, drying clock, notifications, facilitator panel */
(function () {
  'use strict';
  const SCREENS = (window.SCREENS = {});
  const ACT = (window.ACT = {});
  const LS_KEY = 'agap-demo-v5';
  // Final spec (Nov 2026): salted galunggong, 70% → 35% moisture (wet basis), electric at 55 °C = 8 h.
  // Target weight = initial × (100 − 70) ÷ (100 − 35). First-order drying: MR = exp(−k·t), MR at target = 0.1956.
  const MOIST_IN = 70, MOIST_OUT = 35;
  const W0 = 26.4, STD_TARGET = Math.round(W0 * (100 - MOIST_IN) / (100 - MOIST_OUT) * 10) / 10; // 12.2 kg
  const BASE_DUR = 8; // h, electric, galunggong
  const MR_T = 0.1956, KT = Math.log(1 / MR_T);
  const FISH_FACTOR = { Dilis: 7 / 8 };
  const HUM = [82, 68, 54, 42, 35];
  const SPEEDS = { demo30: 30, figma: 49, fast: 180, med: 480, slow: 1200, real: BASE_DUR * 3600 };
  // Temperature spec (revised paper): setting 50–80 °C (standard 70 °C). At 80 °C: heater off, vent + exhaust fan to max,
  // major alarm; heating resumes at 75 °C. KSD301 80 °C thermal switch is the hardware backup. No separate warning level.
  const SETPOINT = 70, SET_MIN = 50, SET_MAX = 80, MAX_TEMP = 80, WARN_TEMP = MAX_TEMP, RESUME_TEMP = 75, HARD_TEMP = 80;
  const BATTERY = { v: 12.8, ah: 120, wh: 1536, hoursFull: 13.2, warn: 30, critical: 15 };
  window.LIMITS = { MAX_TEMP, RESUME_TEMP, WARN_TEMP, HARD_TEMP, SETPOINT, SET_MIN, SET_MAX, STD_TARGET, W0, MOIST_IN, MOIST_OUT, BATTERY };

  const MONTHS = ['Enero', 'Pebrero', 'Marso', 'Abril', 'Mayo', 'Hunyo', 'Hulyo', 'Agosto', 'Setyembre', 'Oktubre', 'Nobyembre', 'Disyembre'];
  const fmtDate = (d) => { d = new Date(d); return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear(); };

  function seedHistory() {
    return [
      { id: 'h3', date: '30 Oktubre 2026', fish: 'Galunggong', initial: 26.4, final: 12.2, target: 12.2, hours: BASE_DUR, mode: 'Electric', starter: 'Mang Jun', status: 'done', temp: 55 },
      { id: 'h2', date: '29 Oktubre 2026', fish: 'Dilis', initial: 12.0, final: 5.5, target: 5.5, hours: 9, mode: 'Biomass', starter: 'Ate Lita', status: 'done', temp: 58 },
      { id: 'h1', date: '28 Oktubre 2026', fish: 'Galunggong', initial: 26.4, final: 12.2, target: 12.2, hours: BASE_DUR, mode: 'Electric', starter: 'Mang Jun', status: 'done', temp: 55 }
    ];
  }
  function seedNotifs() {
    const m = 60000, now = Date.now();
    return [
      { id: 'n1', icon: 'fish', tone: 'info', title: 'Nagsimula ng batch · Mang Jun', desc: 'Umiinit na', at: now - 2 * m, unread: true, seed: true },
      { id: 'n2', icon: 'plug-zap', tone: 'warning', title: 'Inihinto · Ate Lita', desc: 'Huminto ang pag-init', at: now - 5 * m, unread: true, seed: true },
      { id: 'n3', icon: 'flame', tone: 'warning', title: 'Biomass · Ate Lita', desc: 'Kinumpirma', at: now - 10 * m, unread: true, seed: true },
      { id: 'n4', icon: 'circle-check', tone: 'good', title: 'Handa na ang makina', desc: 'Naalis na ang isda', at: now - 60 * m, unread: false, seed: true },
      { id: 'n5', icon: 'droplets', tone: 'info', title: 'Mataas ang humidity', desc: 'Tingnan ang bentilasyon', at: now - 85 * m, unread: false, seed: true },
      { id: 'n6', icon: 'battery-low', tone: 'warning', title: 'Mahina ang baterya', desc: 'Tingnan ang kuryente', at: now - 90 * m, unread: false, seed: true },
      { id: 'n7', icon: 'circle-check', tone: 'good', title: 'Naabot ang target', desc: 'Tuyo na ang isda', at: now - 121 * m, unread: false, seed: true },
      { id: 'n8', icon: 'thermometer', tone: 'warning', title: 'Tapos na', desc: 'Palamigin muna', at: now - 122 * m, unread: false, seed: true },
      { id: 'n9', icon: 'wind', tone: 'info', title: 'Nagpapalamig', desc: 'Huwag hawakan', at: now - 123 * m, unread: false, seed: true }
    ];
  }
  function freshState(scenario) {
    return {
      v: 3, scenario: scenario || null, screen: 'MODE',
      accounts: [{ username: 'MangJun', phone: '09171234567', samahan: 'SUBAD', pin: '123456' }, { username: 'MangJuan', phone: '09181234567', samahan: 'SUBAD', pin: '123456' }], loginUser: '',
      machine: { door: 'closed', trays: true, sensors: true }, maint: { ash: false, glass: false, coil: false },
      loggedIn: false, remember: false, samahan: 'SUBAD', operator: '',
      loginAttempts: 0, lockUntil: 0, pin: '',
      connType: 'wifi', connected: false, source: 'live', machineId: 'AGAP-001',

      power: 'grid', battery: 76,
      batch: null, cooling: false, lastDone: null,
      history: seedHistory(), notifs: seedNotifs(),
      settings: { font: 'm', sound: true, batWarn: 30 },
      speed: 'demo30', failStart: false, noHistory: false,
      lock: null, waiting: null, otherName: 'kasama'
    };
  }

  let S;
  try { S = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e) { S = null; }
  if (!S || S.v !== 3) S = freshState();
  window.S = S;
  const save = (window.save = () => { try { localStorage.setItem(LS_KEY, JSON.stringify(S)); } catch (e) { } });

  /* ---------------- formatting ---------------- */
  const H = (window.H = {});
  H.kg = (n) => (Math.round(n * 10) / 10).toFixed(1);
  H.dur = (h) => { const t = Math.max(0, Math.round(h * 60)); const hh = Math.floor(t / 60), mm = t % 60; return hh ? hh + ' oras ' + mm + ' min' : mm + ' min'; };
  H.durShort = (h) => { const t = Math.max(0, Math.round(h * 60)); const hh = Math.floor(t / 60), mm = t % 60; return hh ? hh + 'h ' + String(mm).padStart(2, '0') + 'm' : mm + 'm'; };
  H.durStack = (h) => { const t = Math.max(0, Math.round(h * 60)); const hh = Math.floor(t / 60), mm = t % 60; return hh ? hh + ' oras<br>' + mm + ' min' : mm + ' min'; };
  H.ago = (at) => { const d = Math.max(0, Date.now() - at) / 60000; if (d < 1) return 'Ngayon lang'; if (d < 60) return Math.round(d) + ' min ang nakalipas'; return Math.round(d / 60) + ' oras ang nakalipas'; };
  H.agoLong = H.ago;
  H.secAgo = (at) => { if (!at) return 'wala pa'; const s = Math.round((Date.now() - at) / 1000); return s < 2 ? 'ngayon lang' : s < 60 ? s + ' seg ang nakalipas' : Math.round(s / 60) + ' min ang nakalipas'; };
  H.esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  H.today = () => fmtDate(Date.now());
  H.me = () => S.operator || 'Mang Jun';
  H.connIcon = () => (S.connType === 'bt' ? 'bluetooth' : 'wifi');
  H.connLabel = () => (S.connType === 'bt' ? 'Bluetooth' : 'Wi-Fi');

  /* ---------------- machine link (live chamber temperature) ---------------- */
  const MC = (window.MC = { t: null, lastAt: 0, prev: {}, offlineNotified: false, sim: { t: 55, latched: false, over: 0, hw: false } });
  // Live = real Raspberry Pi data arriving (within 10 s). Otherwise the app stays connected and uses the
  // clearly-labelled simulated reading, switching to live automatically when telemetry arrives.
  MC.WARN = WARN_TEMP;
  MC.wantLive = () => S.source !== 'sim' && S.scenario !== 'shared';   // Shared Batch always uses the simulated chamber
  MC.live = () => MC.wantLive() && MC.lastAt > 0 && Date.now() - MC.lastAt < 10000;
  MC.online = () => true;
  /** Current chamber reading. {ok, v, heater, limit, warn, err, sim} */
  MC.reading = () => {
    if (MC.live()) {
      if (!MC.online()) return { ok: false, err: 'Walang koneksyon sa makina' };
      const t = MC.t || {};
      if (t.sensor !== 'ok' || typeof t.temp !== 'number') return { ok: false, err: t.sensor === 'missing' ? 'Walang nakitang temperature sensor' : 'Temperature sensor error', limit: !!t.limit };
      return { ok: true, v: Math.round(t.temp), raw: t.temp, heater: !!t.heater, limit: !!t.limit, warn: t.temp >= WARN_TEMP, hw: t.hw_trip === true };
    }
    const v = MC.sim.t;
    return { ok: true, v: Math.round(v), raw: v, heater: !!(S.batch && S.batch.active && S.batch.heat === 'on' && S.batch.mode === 'Electric' && !MC.sim.latched && !MC.sim.hw), limit: MC.sim.latched, warn: v >= WARN_TEMP, hw: MC.sim.hw, sim: true };
  };
  MC.send = (obj) => { if (MC.wantLive() && window.REMOTE && REMOTE.sendMachine) REMOTE.sendMachine(obj); };
  MC.onTelemetry = (msg) => {
    let t; try { t = JSON.parse(msg); } catch (e) { return; }
    if (!MC.wantLive()) { MC.t = t; return; }
    const wasLive = MC.live(), was = wasLive ? (MC.t || {}) : { limit: MC.sim.latched, warn: MC.sim.t >= WARN_TEMP, sensor: 'ok' };
    MC.t = t; MC.lastAt = Date.now(); MC.offlineNotified = false;
    if (!wasLive && S.loggedIn) toast('Live na ang temperature mula sa ' + S.machineId, 'activity', 2600);
    MC.alerts(was.limit, !!t.limit, was.warn, t.temp >= WARN_TEMP, was.sensor, t.sensor, was.hw_trip, t.hw_trip);
    if (t.estop && !was.estop && S.loggedIn && window.FACTRIGGERS) FACTRIGGERS.emer();   // E-stop pressed on the machine
    // Raspberry Pi also reports the battery (INA226) and grid presence (AC opto)
    if (typeof t.soc === 'number') S.battery = Math.max(0, Math.min(100, t.soc));
    if (typeof t.grid === 'boolean' && S.loggedIn && S.connected) {
      if (!t.grid && S.power === 'grid') H.powerCut(false);
      else if (t.grid && S.power === 'none') H.powerBack();
    }
  };
  MC.alerts = (wasLimit, limit, wasWarn, warn, wasSensor, sensor, wasHw, hw) => {
    if (!S.loggedIn) return;
    if (hw && !wasHw) notify({ icon: 'shield-alert', tone: 'critical', title: 'Hardware cutoff 80°C', desc: 'Pinutol ng thermal switch ang heater. I-reset nang manu-mano pagkatapos suriin ang makina.', go: H.monitorId(), cta: 'View' });
    const hm = MC.heatMsg(), fuel = hm.fuel;
    if (limit && !wasLimit) notify({ icon: 'thermometer', tone: 'critical', title: hm.limitT, desc: hm.limitD, go: fuel ? 'OVH' : H.monitorId(), cta: fuel ? 'Ayusin' : 'View' });
    else if (warn && !wasWarn && !limit) notify({ icon: 'thermometer', tone: 'warning', title: 'Mataas ang temperature (70°C+)', desc: Math.round(MC.reading().v) + '°C ang chamber. ' + hm.warnD, go: fuel ? 'OVH' : H.monitorId(), cta: fuel ? 'Ayusin' : 'View' });
    if (sensor && sensor !== 'ok' && wasSensor === 'ok') notify({ icon: 'circle-alert', tone: 'critical', title: 'Temperature sensor error', desc: 'Walang tamang reading. Naka-off ang heater para ligtas.', go: H.monitorId(), cta: 'View' });
  };
  /** Overheat wording by heat source: only Electric can switch its heat off by itself. */
  MC.heatMsg = () => {
    const m = S.batch && S.batch.active ? S.batch.mode : 'Electric';
    if (m === 'Biomass') return { fuel: true, mode: m, warnD: 'Bawasan ang kahoy sa pugon.', limitT: 'Sobrang init (80°C) · bawasan ang apoy', limitD: 'Hindi kayang patayin ng makina ang apoy. Alisin ang ilang kahoy ngayon.', banner: 'Bawasan ang apoy. Bukas na ang vent at fan.', steps: [['flame', 'Alisin ang ilang kahoy sa pugon'], ['wind', 'Isara ang hangin ng pugon'], ['hand', 'Huwag hawakan ang makina']] };
    if (m === 'Solar') return { fuel: true, mode: m, warnD: 'Lilimin ang solar collector.', limitT: 'Sobrang init (80°C) · lilimin ang collector', limitD: 'Hindi kayang patayin ng makina ang init ng araw. Takpan ang collector ngayon.', banner: 'Takpan ang collector. Bukas na ang vent at fan.', steps: [['sun', 'Takpan o lilimin ang solar collector'], ['hand', 'Huwag hawakan ang makina']] };
    return { fuel: false, mode: 'Electric', warnD: 'Operating range ay 50–80°C.', limitT: 'Pinatay ang heater (80°C)', limitD: 'Bukas nang todo ang vent at exhaust fan. Bubukas ulit ang heater pag bumaba sa 75°C.' };
  };
  function simTemp(dt, rate) { // simulated chamber (testing only) – mirrors the firmware rules
    const b = S.batch, sm = MC.sim;
    let target = 30;
    if (b && b.active && b.heat === 'on') target = b.mode === 'Electric' ? (S.power === 'grid' ? b.temp : 30) : b.mode === 'Solar' ? b.temp - 6 + Math.sin(b.h * 4) * 2 - (b.drop || 0) : b.temp + Math.sin(b.h * 7) * 1.5 - (b.drop || 0);
    // Normal drying stays just under the 80 °C alarm. Overheat event: climbs to 80 °C (alarm). Electric: the heater is cut and
    // the event ends. Biomass / Solar: the machine cannot switch off the fire or the sun, so it stays hot until someone taps DONE.
    const fuel = b && b.active && b.mode !== 'Electric';
    target = Math.min(target, MAX_TEMP - 1.5);
    if (sm.over > 0) { sm.overT = (sm.overT || 0) + dt; target = 86; if (!b || !b.active) sm.over = 0; }
    if ((sm.latched && !(sm.over > 0 && fuel)) || sm.hw) target = Math.min(target, 60);
    sm.t += (target - sm.t) * Math.min(1, dt * (sm.over > 0 ? .9 : .5));
    const wasL = sm.latched, wasW = sm.t >= WARN_TEMP;
    if (sm.t >= MAX_TEMP) { sm.t = MAX_TEMP; sm.latched = true; if (!fuel) sm.over = 0; }
    else if (sm.latched && sm.t < RESUME_TEMP) sm.latched = false;
    MC.alerts(wasL, sm.latched, MC.prev.warn, sm.t >= WARN_TEMP, 'ok', 'ok');
    MC.prev.warn = sm.t >= WARN_TEMP || wasW && sm.t >= WARN_TEMP - .5;
  }

  /* ---------------- drying model ---------------- */
  const M = (window.M = {});
  // time to reach the batch target on the first-order curve (scaled for the chosen target and fish)
  M.dur = (b) => {
    b = b || S.batch;
    const std = b.initial * (100 - MOIST_IN) / (100 - MOIST_OUT);
    const s = Math.min(1.2, Math.max(0.05, (b.initial - b.target) / (b.initial - std)));
    const t = BASE_DUR * Math.log(1 / (1 - s * (1 - MR_T))) / KT;
    return Math.max(0.5, t * (FISH_FACTOR[b.fish] || 1));
  };
  M.p = (b) => { b = b || S.batch; return Math.min(1, b.h / M.dur(b)); };
  M.lossShare = (p) => (p >= 1 ? 1 : (1 - Math.exp(-KT * p)) / (1 - MR_T)); // share of the weight loss done
  M.weight = (b) => { b = b || S.batch; return b.initial - (b.initial - b.target) * M.lossShare(M.p(b)); };
  M.pct = (b) => Math.round(M.lossShare(M.p(b || S.batch)) * 100);
  M.stage = (b) => { const s = M.lossShare(M.p(b || S.batch)); return s >= 1 ? 4 : Math.floor(s * 4 + 1e-6); };
  M.hum = (b) => { const s = M.lossShare(M.p(b || S.batch)) * 4; const i = Math.min(3, Math.floor(s)); return Math.round(HUM[i] + (HUM[i + 1] - HUM[i]) * (s - i)); };
  M.temp = () => { const r = MC.reading(); return r.ok ? r.v : null; }; // chamber temperature from the machine (null if unavailable)
  M.remaining = (b) => { b = b || S.batch; return Math.max(0, M.dur(b) - b.h); };
  M.halted = () => (S.machine && S.machine.door !== 'closed') || !!S.fault;   // door open or machine fault: no drying
  M.status = (b) => { b = b || S.batch; if (!b) return ''; if (M.p(b) >= 1) return 'Tuyo na'; if (S.fault) return 'May problema'; if (S.machine && S.machine.door !== 'closed') return 'Bukas ang pinto'; if (b.heat !== 'on') return 'Nakahinto'; const r = MC.reading(); if (b.mode === 'Electric' && r.limit) return 'Max temp'; return 'Umiinit'; };
  M.supply = () => (S.batch && S.batch.active && S.batch.mode === 'Biomass' ? 'Biomass' : S.batch && S.batch.active && S.batch.mode === 'Solar' ? 'Solar' : S.power === 'none' ? 'Battery' : 'Electric');
  M.alt = (b) => { b = b || S.batch; return !!b && (b.mode === 'Biomass' || b.mode === 'Solar'); };

  /* ---------------- router ---------------- */
  let cur = null, timers = [], stack = [], overlay = null;
  const $screen = () => document.getElementById('screen');
  const later = (window.later = (ms, fn) => { const t = setTimeout(fn, ms); timers.push(t); return t; });
  function clearTimers() { timers.forEach(clearTimeout); timers = []; }
  function go(id, opts) {
    opts = opts || {};
    const def = SCREENS[id];
    if (!def) { console.warn('No screen', id); return; }
    if (def.sheet && !opts.asBase) { openOverlay(id); return; }
    closeOverlay(true);
    if (cur && SCREENS[cur] && SCREENS[cur].leave) SCREENS[cur].leave();
    clearTimers();
    if (cur && !opts.replace && cur !== id) { stack.push(cur); if (stack.length > 60) stack.shift(); }
    cur = id; S.screen = id; save();
    render(true);
    if (def.enter) def.enter(opts);
    if (def.after) later(def.after[0], () => { if (cur === id) def.after[1](); });
    facRefresh();
  }
  window.go = go;
  window.curScreen = () => cur;
  function back() {
    if (overlay) { const od = SCREENS[overlay]; if (od && od.onClose) od.onClose(); closeOverlay(); return; }
    const def = SCREENS[cur];
    if (def && def.back !== undefined) {
      if (def.back === null) return;
      if (typeof def.back === 'function') return def.back();
      return go(def.back);
    }
    const prev = stack.pop(); if (prev) go(prev, { replace: true });
  }
  window.back = back;
  function openOverlay(id) {
    const def = SCREENS[id];
    if (def.base) { const b = typeof def.base === 'function' ? def.base() : def.base; if (b && b !== cur) go(b, { replace: false }); }
    overlay = id;
    const scr = $screen();
    const old = scr.querySelector('.ovl'); if (old) old.remove();
    const w = document.createElement('div'); w.className = 'ovl';
    w.innerHTML = '<div class="scrim" data-act="ovScrim"></div>' + (def.dialog ? '<div class="dialog">' + def.sheet() + '</div>' : '<div class="sheet"><div class="grab"></div>' + def.sheet() + '</div>');
    scr.appendChild(w);
    if (def.enter) def.enter();
    facRefresh();
  }
  function closeOverlay(silent) { const scr = $screen(); if (!scr) return; const old = scr.querySelector('.ovl'); if (old) old.remove(); overlay = null; if (!silent) facRefresh(); }
  window.openOverlay = openOverlay; window.closeOverlay = () => closeOverlay();
  window.curOverlay = () => overlay;
  ACT.ovScrim = () => { const d = SCREENS[overlay]; if (d && d.scrimClose === false) return; if (d && d.onClose) d.onClose(); closeOverlay(); };
  ACT.close = () => closeOverlay();

  /* ---------------- chrome ---------------- */
  const LOGO = 'assets/img/logo-96.png';
  window.LOGO = LOGO;
  function statusbar(light) {
    const d = new Date(); const t = d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0');
    return '<div class="statusbar ' + (light ? 'light' : '') + '" data-act="sbTap"><span>' + t + '</span><span class="sys">' +
      '<svg width="16" height="12" viewBox="0 0 16 12" fill="currentColor"><rect x="0" y="8" width="3" height="4" rx=".5"/><rect x="4.3" y="5.5" width="3" height="6.5" rx=".5"/><rect x="8.6" y="3" width="3" height="9" rx=".5"/><rect x="12.9" y="0" width="3" height="12" rx=".5" opacity=".35"/></svg>' +
      '<svg width="16" height="12" viewBox="0 0 24 18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M2 6.5a15 15 0 0 1 20 0"/><path d="M5.5 10a10 10 0 0 1 13 0"/><path d="M9 13.5a5 5 0 0 1 6 0"/><circle cx="12" cy="16.5" r=".8" fill="currentColor"/></svg>' +
      '<svg width="24" height="12" viewBox="0 0 26 12"><rect x=".75" y=".75" width="21.5" height="10.5" rx="3" fill="none" stroke="currentColor" stroke-width="1.3"/><rect x="2.5" y="2.5" width="14.8" height="7" rx="1.5" fill="currentColor"/><rect x="23.5" y="4" width="1.8" height="4" rx=".8" fill="currentColor"/></svg></span></div>';
  }
  function androidnav(light) {
    return '<div class="androidnav ' + (light ? 'light' : '') + '"><button data-act="aBack" aria-label="Back"><svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor"><path d="M10 1v10L1.5 6z"/></svg></button>' +
      '<button data-act="aHome" aria-label="Home"><svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="6" cy="6" r="4.8"/></svg></button>' +
      '<button data-act="aRecent" aria-label="Recent apps"><svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="1.2" y="1.2" width="9.6" height="9.6" rx="1.5"/></svg></button></div>';
  }
  const backBtn = () => '<button class="back" data-act="barBack" aria-label="Back">' + ic('arrow-left', 26, '', 2.4) + '</button>';
  function appbar(def) {
    const bar = typeof def.bar === 'function' ? def.bar() : def.bar;
    if (!bar) return '';
    if (bar.brand) return '<div class="appbar">' + (bar.back ? backBtn() : '') + '<div class="brand"><img class="logo-mark" src="' + LOGO + '" alt="AGAP logo" data-logo><b>AGAP</b></div>' + (bar.right || '') + '</div>';
    return '<div class="appbar">' + (bar.back !== false && bar.back !== undefined ? backBtn() : '') + '<h1>' + bar.title + '</h1>' + (bar.right || '') + '<img class="logo-mark logo-right" src="' + LOGO + '" alt="AGAP" data-logo></div>';
  }
  ACT.barBack = () => { const def = SCREENS[cur]; const bar = typeof def.bar === 'function' ? def.bar() : def.bar; if (bar && typeof bar.back === 'string') return go(bar.back); if (bar && typeof bar.back === 'function') return bar.back(); back(); };
  ACT.aBack = () => back();
  ACT.aHome = () => { if (!S.loggedIn) return go('00'); go(H.homeId()); };
  ACT.aRecent = () => toast('Recent apps: AGAP');

  function bnav(active) {
    const unread = S.notifs.filter((n) => n.unread).length;
    const sh = S.scenario === 'shared' && window.SB ? SB.navMid() : null;
    const items = [['dash', 'house', 'Home', 'navDash'], ['rekord', 'history', 'Rekord', 'navRekord'], ['new', 'plus', sh ? sh.label : 'Bagong<br>Batch', 'navNew'], ['abiso', 'bell', 'Abiso', 'navAbiso'], ['more', 'menu', 'Iba pa', 'navMore']];
    return '<nav class="bnav">' + items.map((it) => {
      if (it[0] === 'new') return '<button data-act="navNew" data-nav="new" class="' + (active === 'new' ? 'on' : '') + '"><span class="fab ' + (sh && sh.locked ? 'locked' : '') + ((S.batch && S.batch.active) || (S.scenario === 'shared' && S.waiting) ? ' busy' : '') + '">' + ic(sh && sh.locked ? 'lock' : 'plus', 26, '', 2.2) + '</span><span class="mid">' + it[2] + '</span></button>';
      return '<button data-act="' + it[3] + '" data-nav="' + it[0] + '" class="' + (active === it[0] ? 'on' : '') + '">' + ic(it[1], 24) + (it[0] === 'abiso' && unread ? '<span class="badge">' + unread + '</span>' : '') + '<span>' + it[2] + '</span></button>';
    }).join('') + '</nav>';
  }
  ACT.navDash = () => go(H.homeId());
  ACT.navRekord = () => (S.scenario === 'shared' ? go('SB46') : go(S.noHistory || !S.history.length ? 'ST_WALANG_REKORD' : '25'));
  ACT.navNew = () => {
    if (S.scenario === 'shared') return SB.onNew();
    if (S.batch && S.batch.active) return go('S08');
    if (S.machine && S.machine.door !== 'closed') return go('S06');
    go('S11a');
  };
  ACT.navAbiso = () => go('16');
  ACT.navMore = () => go('30');
  H.homeId = () => {
    if (S.scenario === 'shared' && window.SB) return SB.homeId();
    if (!S.connected) return 'ST_WALANG_KONEKSYON';
    return S.batch && S.batch.active ? '06' : '05';
  };
  H.monitorId = () => (S.batch && S.batch.active && M.alt(S.batch) ? '21' : S.scenario === 'shared' ? 'SB05' : '15');

  function render(fresh) {
    const def = SCREENS[cur]; if (!def) return;
    const scr = $screen();
    let view = scr.querySelector('.view');
    const scrollTop = !fresh && view && view.querySelector('.body') ? view.querySelector('.body').scrollTop : 0;
    const light = !!def.light;
    const a = def.actions ? def.actions() : '';
    const html = (def.raw ? def.raw() : statusbar(light) + appbar(def) + '<div class="body ' + (def.nopad ? 'nopad' : '') + '">' + def.body() + '</div>' + (a ? '<div class="actions">' + a + '</div>' : '') + (def.nav ? bnav(def.nav) : '') + androidnav(light)) +
      '';
    if (fresh || !view) { scr.innerHTML = '<div class="view ' + (def.cls || '') + '">' + html + '</div>'; }
    else {
      // keep focus/typing safe: don't re-render while an input inside the view is focused
      if (view.contains(document.activeElement) && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
      view.className = 'view ' + (def.cls || ''); view.innerHTML = html;
      const b = view.querySelector('.body'); if (b) b.scrollTop = scrollTop;
    }
    if (def.mounted) def.mounted(!!fresh);   // fresh = first draw after navigating here (not a live refresh)
    bindLogoPress();
  }
  window.rerender = () => render(false);

  /* ---------------- toasts & heads-up notifications ---------------- */
  function toast(msg, icon, ms) {
    const scr = $screen(); const t = document.createElement('div'); const def = SCREENS[cur];
    t.className = 'toast' + (def && def.nav ? '' : ' nonav');
    t.innerHTML = ic(icon || 'circle-check', 20) + '<span>' + msg + '</span>';
    scr.appendChild(t); setTimeout(() => t.remove(), ms || 2600);
  }
  window.toast = toast;
  let audioCtx;
  function chime(kind) {
    if (!S.settings.sound) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const notes = kind === 'critical' ? [880, 660, 880, 660] : kind === 'good' ? [660, 880, 1046] : [784, 988];
      notes.forEach((f, i) => {
        const o = audioCtx.createOscillator(), g = audioCtx.createGain();
        o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(audioCtx.destination);
        const t0 = audioCtx.currentTime + i * .16; g.gain.setValueAtTime(.0001, t0); g.gain.exponentialRampToValueAtTime(.18, t0 + .02); g.gain.exponentialRampToValueAtTime(.0001, t0 + .15);
        o.start(t0); o.stop(t0 + .16);
      });
      if (navigator.vibrate) navigator.vibrate(kind === 'critical' ? [200, 100, 200, 100, 300] : [120, 60, 120]);
    } catch (e) { }
  }
  /** tone: 'critical' (red) | 'warning' (yellow) | 'good' | 'info' */
  function notify(n) {
    const item = Object.assign({ id: 'n' + Date.now() + Math.random().toString(36).slice(2, 5), at: Date.now(), unread: true, tone: 'info' }, n);
    S.notifs.unshift(item); if (S.notifs.length > 40) S.notifs.length = 40; save();
    const scr = $screen();
    scr.querySelectorAll('.headsup').forEach((e) => e.remove());
    const el = document.createElement('div');
    el.className = 'headsup ' + (item.tone || '');
    el.innerHTML = '<div style="flex:1;min-width:0"><div class="meta"><img class="appic" src="' + LOGO + '" alt="">AGAP · ngayon</div><div class="t">' + H.esc(item.title) + '</div><div class="d">' + H.esc(item.desc) + '</div>' +
      (item.go ? '<div class="act"><span>' + H.esc(item.cta || 'Open') + '</span><span style="color:var(--text2)" data-dismiss>Dismiss</span></div>' : '') + '</div>' +
      '<div class="hic">' + ic(item.icon || 'bell', 28) + '</div>';
    el.addEventListener('click', (e) => {
      e.stopPropagation(); el.classList.add('out'); setTimeout(() => el.remove(), 300);
      if (e.target.closest('[data-dismiss]')) return;
      item.unread = false; save();
      if (item.go) go(item.go);
    });
    scr.appendChild(el);
    chime(item.tone);
    setTimeout(() => { if (el.isConnected) { el.classList.add('out'); setTimeout(() => el.remove(), 300); } }, item.tone === 'critical' ? 14000 : 7000);
    rerenderSoft();
    return item;
  }
  window.notify = notify;
  function rerenderSoft() { const def = SCREENS[cur]; if (def && (def.live || def.nav)) render(false); }

  /* ---------------- drying engine ---------------- */
  let lastTick = Date.now(), lastRender = 0;
  function tick() {
    const now = Date.now(); const dt = Math.min(2, (now - lastTick) / 1000); lastTick = now;
    const b = S.batch;
    let rate = BASE_DUR / (SPEEDS[S.speed] || 30); if (b && b.mode === 'Solar') rate *= .75;
    const follower = window.PAIR && window.PAIR.follower();
    if (!MC.live() && !follower) simTemp(dt, rate);   // a linked guest phone shows the host's chamber
    // live data stopped: stay connected, fall back to the labelled simulated reading
    if (MC.wantLive() && MC.lastAt && !MC.live() && !MC.offlineNotified && S.loggedIn) {
      MC.offlineNotified = true; if (MC.t && typeof MC.t.temp === 'number') MC.sim.t = MC.t.temp;
      notify({ icon: 'wifi-off', tone: 'warning', title: 'Nawala ang live data', desc: 'SIMULATED muna ang temperature. Tuloy pa rin ang safety limit ng makina.', go: H.homeId(), cta: 'View' });
    }
    if (b && b.active && follower) { const r = MC.reading(); if (r.ok) { b.tSum = (b.tSum || 0) + r.raw * dt; b.tN = (b.tN || 0) + dt; } }
    if (b && b.active && !follower) {
      const heating = b.heat === 'on' && (M.alt(b) || S.power === 'grid') && !M.halted();
      if (heating) {
        b.h += dt * rate;
        if (b.drop) b.drop = Math.max(0, b.drop - dt * rate * (b.refuel ? 30 : 0));
        if (b.drop === 0) b.refuel = false;
      }
      const r = MC.reading(); if (r.ok) { b.tSum = (b.tSum || 0) + r.raw * dt; b.tN = (b.tN || 0) + dt; }
      if (S.power === 'none') {
        const prev = S.battery; S.battery = Math.max(5, S.battery - dt * rate * 6);
        if (prev > S.settings.batWarn && S.battery <= S.settings.batWarn && !b.batNotified) {
          b.batNotified = true;
          notify({ icon: 'battery-low', tone: 'warning', title: 'Mahina ang baterya', desc: Math.round(S.battery) + '% na lang. Tingnan ang kuryente.', go: 'ST_BATERYA', cta: 'View' });
        }
      }
      if (M.alt(b) && heating && !b.autoDropDone && b.bioStart != null && b.h - b.bioStart > Math.max(.6, (M.dur(b) - b.bioStart) * .35)) { b.autoDropDone = true; ACT.facTempDrop(); if (window.PAIR) PAIR.relayFac('drop'); }
      const st = M.stage(b); b.notified = b.notified || {};
      if (st >= 1 && st < 4 && !b.notified[st]) {
        b.notified[st] = true;
        const msgs = { 1: ['25% na', 'Timbang ngayon: ' + H.kg(M.weight(b)) + ' kg.', 'scale'], 2: ['Kalahati na', H.kg(M.weight(b)) + ' kg · mga ' + H.dur(M.remaining(b)) + ' pa.', 'chart-line'], 3: ['Malapit nang matuyo', '75% na · humidity ' + M.hum(b) + '%.', 'droplets'] };
        const m = msgs[st]; notify({ icon: m[2], tone: 'info', title: m[0], desc: m[1], go: H.monitorId(), cta: 'Monitor' });
      }
      if (M.p(b) >= 1) finishBatch();
      save();
    }
    if (S.cooling && S.coolUntil && now > S.coolUntil) { S.cooling = false; save(); }
    if (now - lastRender > 900) { lastRender = now; const def = SCREENS[cur]; if (def && def.live) render(false); facStat(); }
  }
  H.avgTemp = (b) => (b && b.tN ? Math.round(b.tSum / b.tN) : b ? b.temp : SETPOINT);
  function finishBatch() {
    const b = S.batch; b.active = false; b.doneAt = Date.now();
    MC.send({ cmd: 'stop' });
    const rec = { id: 'h' + Date.now(), date: H.today(), fish: b.fish, initial: b.initial, final: b.target, target: b.target, hours: b.h, mode: b.mode, starter: b.starter, starterDev: b.starterDev, status: 'done', temp: H.avgTemp(b) };
    S.lastDone = rec;
    if (S.scenario === 'shared') { SB.onDone(rec); return; }
    notify({ icon: 'circle-check', tone: 'good', title: 'Tuyo na ang isda!', desc: 'Naabot ang ' + H.kg(b.target) + ' kg. Palamigin bago alisin.', go: M.alt(b) ? 'ST_TAPOS_BIO' : '24', cta: 'View' });
    if (M.alt(b)) go('ST_TAPOS_BIO');
    else { S.cooling = true; S.coolUntil = Date.now() + 20 * 60000 / (SPEEDS.real / SPEEDS[S.speed]); go('17'); }
    save();
  }
  window.finishBatch = finishBatch;
  H.addRecord = (rec) => { if (!S.history.find((r) => r.id === rec.id)) S.history.unshift(rec); S.noHistory = false; save(); };
  H.stopBatch = (by, reason) => {
    const bb = S.batch; if (!bb) return null;
    MC.send({ cmd: 'stop' });
    const rec = { id: 'h' + Date.now(), date: H.today(), fish: bb.fish, initial: bb.initial, final: +H.kg(M.weight(bb)), target: bb.target, hours: bb.h, mode: bb.mode, starter: bb.starter, starterDev: bb.starterDev, status: 'stopped', temp: H.avgTemp(bb), stopAt: M.p(bb), stoppedBy: by || H.me(), reason: reason || '' };
    S.batch = null; S.lastStopped = rec; H.addRecord(rec); save(); return rec;
  };
  H.startBatch = (starter) => {
    const f = S.form || {};
    S.batch = { active: true, fish: f.fish || 'Galunggong', initial: W0, target: f.target || STD_TARGET, temp: f.temp || SETPOINT, h: 0, mode: (window.U && U.dryMode && U.dryMode()) || (S.power === 'none' ? 'Biomass' : 'Electric'), heat: 'on', starter: starter || H.me(), startedAt: Date.now(), starterDev: (!starter || starter === H.me()) && window.PAIR && window.PAIR.role ? window.PAIR.dev : null };
    if (S.batch.mode === 'Biomass') S.batch.bioStart = 0;
    S.cooling = false; save();
    MC.send({ cmd: 'start', mode: S.batch.mode === 'Electric' ? 'electric' : 'biomass', setpoint: S.batch.temp });
    notify({ icon: 'fish', tone: 'info', title: 'Nagsimula ang pagpapatuyo', desc: (S.batch.fish === 'Iba pa' ? 'Isda' : S.batch.fish) + ' · sinimulan ni ' + S.batch.starter + '.', go: H.monitorId(), cta: 'Monitor' });
  };
  // In Shared Batch only the starter decides; the other phone is told who will.
  H.powerMsg = (kind) => {
    const bb = S.batch, on = bb && bb.active, mine = !on || S.scenario !== 'shared' || !window.SB || SB.mine(bb);
    if (kind === 'cut') return on && !mine
      ? { icon: 'unplug', tone: 'critical', title: 'Nawalan ng kuryente', desc: 'Huminto ang pag-init. Baterya muna ang gamit. Si ' + bb.starter + ' ang magpapasya.', go: H.monitorId(), cta: 'Monitor' }
      : { icon: 'unplug', tone: 'critical', title: 'Nawalan ng kuryente', desc: 'Huminto ang pag-init. Baterya muna ang gamit.' + (on ? ' Kailangan ang desisyon mo.' : ''), go: on ? '18' : H.homeId(), cta: on ? 'Next' : 'Open' };
    return on && !mine
      ? { icon: 'plug-zap', tone: 'good', title: 'Bumalik ang kuryente', desc: 'Si ' + bb.starter + ' ang magpapasya kung babalik sa kuryente.', go: H.monitorId(), cta: 'Monitor' }
      : { icon: 'plug-zap', tone: 'good', title: 'Bumalik ang kuryente', desc: on ? 'Ibalik sa kuryente ang pag-init?' : 'May kuryente na ulit ang makina.', go: on ? '23' : H.homeId(), cta: on ? 'Answer' : 'Open' };
  };
  H.powerCut = (direct) => {
    if (S.power === 'none') return;
    S.power = 'none';
    if (S.batch && S.batch.active && S.batch.mode === 'Electric') S.batch.heat = 'paused';
    save();
    if (direct) { go('18'); return; }
    notify(H.powerMsg('cut'));
  };
  H.powerBack = () => {
    if (S.power === 'grid') return;
    S.power = 'grid'; save();
    notify(H.powerMsg('back'));
  };

  /* ---------------- events ---------------- */
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-go],[data-act]');
    if (!el || !el.closest('#screen')) return;
    if (el.dataset.go) { go(el.dataset.go); return; }
    const fn = ACT[el.dataset.act]; if (fn) fn(el.dataset.arg, el, e);
  });
  document.addEventListener('keydown', (e) => {
    if (e.target.closest && e.target.closest('input,select,textarea')) { if (e.key === 'Escape') e.target.blur(); return; }
    if (e.key === '`' || e.key === 'F2') { e.preventDefault(); facToggle(); return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const def = SCREENS[overlay] || SCREENS[cur];
    const k = e.key.length === 1 ? e.key.toUpperCase() : e.key;
    if (def && def.keys && def.keys[k]) { e.preventDefault(); const t = def.keys[k]; typeof t === 'function' ? t() : go(t); return; }
    if (k === 'Escape' || k === 'Backspace') { e.preventDefault(); back(); }
  });
  function bindLogoPress() {
    document.querySelectorAll('#screen [data-logo]').forEach((img) => {
      if (img._lp) return; img._lp = true; let t;
      img.addEventListener('pointerdown', () => { t = setTimeout(() => { facToggle(true); if (navigator.vibrate) navigator.vibrate(40); }, 650); });
      ['pointerup', 'pointerleave'].forEach((ev) => img.addEventListener(ev, () => clearTimeout(t)));
      img.addEventListener('contextmenu', (e) => e.preventDefault());
    });
  }
  let sbTaps = [];
  ACT.sbTap = () => { const n = Date.now(); sbTaps = sbTaps.filter((x) => n - x < 700); sbTaps.push(n); if (sbTaps.length >= 3) { sbTaps = []; facToggle(true); } };

  /* ---------------- facilitator panel ---------------- */
  function facToggle(force) { const f = document.getElementById('fac'); const open = force === undefined ? !f.classList.contains('open') : force; f.classList.toggle('open', open); if (open) facBuild(); }
  window.facToggle = facToggle;
  function fb(label, act, sub, cls) { return '<button class="fb ' + (cls || '') + '" data-fac="' + act + '">' + label + (sub ? '<small>' + sub + '</small>' : '') + '</button>'; }
  function facStat() {
    const el = document.getElementById('facStat'); if (!el) return;
    const b = S.batch, r = MC.reading();
    el.innerHTML = 'Scenario: <b>' + (S.scenario === 'shared' ? 'Shared Batch' : S.scenario === 'orig' ? 'Single phone' : '—') + '</b><br>' +
      'Screen: <b>' + H.esc((SCREENS[overlay || cur] || {}).name || cur) + '</b><br>' +
      'Batch: <b>' + (b && b.active ? b.fish + ' · ' + M.pct(b) + '% · ' + H.dur(b.h) + ' · ' + M.status(b) + ' · ' + b.mode : 'none') + '</b><br>' +
      'Chamber: <b>' + (r.ok ? r.v + '°C' + (r.limit ? ' · LIMIT' : r.warn ? ' · near max' : '') : r.err) + '</b> · source <b>' + (MC.live() ? 'LIVE machine' : 'SIMULATED') + '</b><br>' +
      'Machine data: <b>' + (MC.live() ? 'live · last ' + H.secAgo(MC.lastAt) : MC.wantLive() ? 'no live data → simulated' : 'simulated') + '</b><br>' +
      'Power: <b>' + (S.power === 'grid' ? 'on' : 'OUTAGE') + '</b> · battery <b>' + Math.round(S.battery) + '%</b><br>' +
      'Remote code: <b style="font-size:15px;letter-spacing:2px">' + (window.PAIR && PAIR.role === 'guest' && PAIR.active() ? PAIR.code + '</b> (host phone)<b>' : window.REMOTE ? REMOTE.code : '—') + '</b> · ' + (window.REMOTE && REMOTE.online ? '<b style="color:#6ee7a8">online</b>' : '<span style="color:#f6b26b">offline</span>') + '<br>' +
      (S.scenario === 'shared' ? 'Setup lock: <b>' + (S.lock ? (S.lock.by === 'me' ? 'this phone' : S.otherName) : 'free') + '</b>' + (S.waiting ? ' · waiting for fish removal (' + S.waiting.kind + ')' : '') : '');
  }
  function facRefresh() { if (document.getElementById('fac').classList.contains('open')) facStat(); }
  function facBuild() {
    const sc = document.querySelector('#fac .scroll');
    const shared = S.scenario === 'shared';
    const allScreens = Object.keys(SCREENS).filter((k) => SCREENS[k].name).sort((a, b) => SCREENS[a].name.localeCompare(SCREENS[b].name, 'en', { numeric: true }));
    const speedSel = '<h4>Drying clock speed</h4><select id="facSpeed">' +
      [['demo30', 'Test (~30 s per batch)'], ['figma', 'Figma demo (~50 s)'], ['fast', 'Fast (~3 min)'], ['med', 'Medium (~8 min)'], ['slow', 'Slow (~20 min)'], ['real', 'Real time (8 h)']].map((o) => '<option value="' + o[0] + '"' + (S.speed === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select>';
    if (shared && window.PAIR && PAIR.role) {
      // Two linked phones: only the events that matter for the demo; each one appears on both phones.
      sc.innerHTML = '<div class="stat" id="facStat"></div>' +
        '<h4>Linked phones (' + (PAIR.role === 'host' ? 'Host' : 'Join') + ' · code ' + PAIR.code + ')</h4><div class="small" style="opacity:.8;margin:-4px 0 8px">Events below appear on both phones.</div>' +
        '<h4>Power and battery</h4><div class="grid">' + fb('⚡ Power outage', 'cut', 'alert + continue/stop question', 'hot') + fb('Power restored', 'back', 'asks to switch back') +
        fb('Low battery', 'lowbat', '15%') + fb('Temperature drop', 'drop', 'biomass / solar') + '</div>' +
        '<h4>Machine alarms</h4><div class="grid">' + fb('Overheating', 'simOver', 'climbs to the 80°C alarm', 'hot') + fb('Overheat handled', 'overFix', 'same as DONE') + fb('Door open', 'S06') + fb('Machine problem', 'S07') + fb('Emergency stop', 'emer') + '</div>' +
        speedSel + '<div class="grid mt8">' + fb('Finish batch', 'finish') + '</div>' +
        '<h4>Demo</h4><div class="grid">' + fb('Unlink phones', 'unlink', PAIR.partner ? 'with ' + PAIR.partnerName() : 'no partner yet', 'hot') + fb('Change scenario', 'mode', 'back to start') + fb('Reset demo', 'reset', 'clears saved data', 'hot') + '</div>';
      facStat();
      document.getElementById('facSpeed').onchange = (e) => { S.speed = e.target.value; save(); facStat(); };
      return;
    }
    sc.innerHTML =
      '<div class="stat" id="facStat"></div>' +
      '<h4>Temperature source</h4><div class="grid">' + fb('Live machine (Raspberry Pi)', 'srcLive', 'real chamber sensor', MC.live() ? 'on' : '') + fb('Simulated (testing)', 'srcSim', 'no machine needed', MC.live() ? '' : 'on') + '</div>' +
      '<h4>Drying clock speed</h4><select id="facSpeed">' +
      [['demo30', 'Test (~30 s per batch)'], ['figma', 'Figma demo (~50 s)'], ['fast', 'Fast (~3 min)'], ['med', 'Medium (~8 min)'], ['slow', 'Slow (~20 min)'], ['real', 'Real time (8 h)']].map((o) => '<option value="' + o[0] + '"' + (S.speed === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select>' +
      '<div class="grid mt8">' + fb('+1 hour', 'skip1') + fb('Finish batch', 'finish') + '</div>' +
      '<h4>Power and battery</h4><div class="grid">' +
      fb('⚡ Power outage', 'cut', 'alert + continue/stop question', 'hot') + fb('Power restored', 'back', 'asks to switch back') +
      fb('Low battery', 'lowbat', '15%') + fb('Temperature drop', 'drop', 'biomass / solar') +
      fb('Overheating', 'simOver', 'climbs to the 80°C alarm') + fb('Overheat handled', 'overFix', 'same as DONE') + fb('Hardware 80°C trip (sim)', 'simHw', 'thermal switch') +
      '</div><h4>Machine and connection</h4><div class="grid">' +
      fb('Door open', 'S06', 'D') + fb('Machine problem', 'S07', 'E') + fb('Emergency stop', 'emer') +
      fb('Connection lost', 'lost', 'L') + fb('Session expired', 'S18', 'X') +
      fb('Start will fail', 'failStart', S.failStart ? 'ON' : 'off · F', S.failStart ? 'on' : '') +
      fb('No records', 'nohist', S.noHistory ? 'ON' : 'off', S.noHistory ? 'on' : '') + fb('No new alerts', 'S14', 'N') +
      '</div>' +
      (shared && window.PAIR && PAIR.role ? '<h4>Linked phones (' + (PAIR.role === 'host' ? 'Host' : 'Join') + ' · code ' + PAIR.code + ')</h4><div class="grid">' + fb('Unlink phones', 'unlink', PAIR.partner ? 'with ' + PAIR.partnerName() : 'no partner yet', 'hot') + '</div>' : '') +
      '<h4>Go to screen</h4><select id="facJump"><option value="">— choose —</option>' + allScreens.map((k) => '<option value="' + k + '">' + H.esc(SCREENS[k].name) + '</option>').join('') + '</select>' +
      '<h4>Demo</h4><div class="grid">' + fb('Change scenario', 'mode', 'back to start') + fb('Reset demo', 'reset', 'clears saved data', 'hot') + '</div>' +
      '<h4>Keyboard shortcuts</h4><div class="kbd"><code>`</code> or <code>F2</code> open/close · <code>Esc</code> back<br>' +
      '<code>H</code> overheating · <code>D</code> door open · <code>E</code> machine problem · <code>L</code> connection lost · <code>X</code> session expired (on Home and Monitor)<br>' +
      'On a phone: long-press the logo, or tap the clock 3 times.</div>';
    facStat();
    document.getElementById('facSpeed').onchange = (e) => { S.speed = e.target.value; save(); facStat(); };
    document.getElementById('facJump').onchange = (e) => { if (e.target.value) { const k = e.target.value; e.target.value = ''; if (SCREENS[k].sheet) openOverlay(k); else go(k); } };
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-fac]'); if (!b) return;
    const a = b.dataset.fac; const fn = FAC[a]; if (fn) fn(); else if (SCREENS[a]) go(a);
    if (window.PAIR) window.PAIR.relayFac(a);
    facBuild();
  });
  const FAC = (window.FAC = {
    srcLive: () => { S.source = 'live'; save(); rerender(); },
    srcSim: () => { S.source = 'sim'; MC.sim.t = MC.reading().ok ? MC.sim.t : 30; save(); rerender(); },
    simOver: () => { if (window.PAIR && PAIR.follower()) return; if (MC.live()) { toast('Live data – switch to Simulated first', 'info'); return; } MC.sim.over = 1; MC.sim.overT = 0; },
    overFix: () => { if (window.PAIR && PAIR.follower()) return; MC.sim.over = 0; MC.sim.overT = 0; },
    simHw: () => { if (window.PAIR && PAIR.follower()) return; if (MC.live()) { toast('Live data – switch to Simulated first', 'info'); return; } const was = MC.sim.hw; MC.sim.hw = !was; if (!was) MC.alerts(false, false, true, false, 'ok', 'ok', false, true); else toast('Thermal switch reset', 'circle-check'); rerender(); },
    skip1: () => { if (S.batch && S.batch.active) { S.batch.h += 1; save(); rerender(); } else toast('No batch running', 'info'); },
    finish: () => { if (S.batch && S.batch.active) { S.batch.h = M.dur(S.batch); save(); } else toast('No batch running', 'info'); },
    cut: () => H.powerCut(false),
    back: () => H.powerBack(),
    lowbat: () => { const was = S.battery; S.battery = 15; save(); if (was <= 15 && window.PAIR && PAIR.follower()) return; notify({ icon: 'battery-low', tone: 'warning', title: 'Mahina ang baterya', desc: '15% na lang ang baterya ng makina. Tingnan ang kuryente.', go: 'ST_BATERYA', cta: 'View' }); },
    drop: () => ACT.facTempDrop(),
    emer: () => {
      // The machine stops: end the batch and keep it in Rekord. With linked phones the host does this once.
      if (S.batch && S.batch.active && !(window.PAIR && PAIR.follower())) {
        const rec = H.stopBatch('Makina', 'Emergency stop');
        if (S.scenario === 'shared' && rec) { S.waiting = { kind: 'stopped', rec: rec }; S.lock = null; save(); }
      }
      notify({ icon: 'octagon-alert', tone: 'critical', title: 'Huminto ang makina', desc: 'Emergency stop. Lumayo sa apoy at tingnan ang makina.', go: 'ST_EMERHENSIYA', cta: 'View' }); go('ST_EMERHENSIYA'); },
    lost: () => { S.connected = false; save(); go(S.batch && S.batch.active ? 'S04' : 'ST_WALANG_KONEKSYON'); },
    failStart: () => { S.failStart = !S.failStart; save(); },
    nohist: () => { S.noHistory = !S.noHistory; save(); rerender(); },
    mode: () => { if (window.PAIR && PAIR.role) PAIR.leave(); go('MODE'); facToggle(false); },
    unlink: () => { if (window.PAIR) window.PAIR.leave(); toast('Phones unlinked', 'smartphone'); facBuild(); },
    reset: () => { const n = Date.now(); if (!FAC._armed || n - FAC._armed > 4000) { FAC._armed = n; setTimeout(() => { const b = document.querySelector('[data-fac="reset"]'); if (b) b.innerHTML = 'Tap AGAIN to reset<small>clears batch, records and login</small>'; }, 0); return; } FAC._armed = 0; window.__resetDemo(); }
  });
  ACT.facTempDrop = () => {
    const b = S.batch; if (!b || !b.active) { toast('No batch running', 'info'); return; }
    if (!M.alt(b)) { toast('Only for biomass or solar heating', 'info'); return; }
    b.drop = 14; b.refuel = false; save();
    if (b.mode === 'Solar') notify({ icon: 'cloud-rain', tone: 'warning', title: 'Bumaba ang temperature', desc: 'Natatakpan ng ulap ang araw. Maghintay o lumipat sa biomass.', go: '21', cta: 'View' });
    else notify({ icon: 'thermometer', tone: 'warning', title: 'Bumaba ang temperature', desc: 'Dagdagan ang panggatong at ayusin ang hangin ng apoy.', go: '21', cta: 'View' });
  };
  window.FACTRIGGERS = FAC;
  window.facRefreshRemote = () => { facStat(); const el = document.getElementById('modeRemote'); if (el && window.REMOTE) el.innerHTML = remoteLine(); };
  function remoteLine() { return 'Remote code: <b style="letter-spacing:2px;font-size:1.0625rem">' + REMOTE.code + '</b> · ' + (REMOTE.online ? 'ready' : 'no internet'); }
  window.remoteLine = remoteLine;
  window.__resetDemo = () => {
    try { localStorage.removeItem(LS_KEY); } catch (e) { }
    if (window.PAIR && PAIR.role) { PAIR.leave(); setTimeout(() => location.reload(), 700); } else location.reload();
  };
  window.__fresh = freshState; window.__statusbar = statusbar; window.__androidnav = androidnav;
  document.getElementById('facClose').onclick = () => facToggle(false);
  document.getElementById('facTab').onclick = () => facToggle(true);

  function fit() {
    const d = document.getElementById('device');
    if (window.innerWidth <= 520) { d.style.transform = ''; return; }
    d.style.transform = 'scale(' + Math.min(1, (window.innerHeight - 70) / 820, (window.innerWidth - 20) / 380) + ')';
  }
  window.addEventListener('resize', fit);
  window.applyFont = () => { const px = ({ s: '14px', m: '16px', l: '18px' })[S.settings.font] || '16px'; document.documentElement.style.setProperty('--fs', px); document.documentElement.style.fontSize = px; };
  window.boot = function () {
    fit(); applyFont();
    let start = S.screen && SCREENS[S.screen] ? S.screen : 'MODE';
    if (SCREENS[start] && SCREENS[start].transient) start = S.loggedIn ? '03' : (S.scenario ? '00' : 'MODE');
    if (S.loggedIn && !S.remember && start !== 'MODE') start = 'L01';
    else if (S.loggedIn && start !== 'MODE') start = '03'; // pick and connect the machine on every app open
    cur = null; go(start, { replace: true });
    setInterval(tick, 250);
    setInterval(() => { const sb = document.querySelector('#screen .statusbar span'); if (sb) { const d = new Date(); sb.textContent = d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0'); } }, 15000);
  };
})();
