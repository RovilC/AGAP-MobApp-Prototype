/* AGAP prototype – link two real phones for the Shared Batch demo (no database).
 *
 * Phone A taps Host and shows a 4-digit code; phone B taps Join and enters it. Both talk through the same
 * public MQTT relay as the remote controller. The HOST phone is the machine: it runs the drying clock and
 * keeps the shared state (batch, setup lock, fish waiting, power, battery, records). It publishes that state
 * whenever it changes. The GUEST phone shows the host's state and sends its own changes as patches; the host
 * accepts or rejects them (e.g. a setup lock already taken) and publishes the result to both.
 * Each phone keeps its own login, screens and notifications. Events caused by the other phone are turned into
 * the same notifications and screens as in the one-phone flow.
 */
(function () {
  'use strict';
  const SC = window.SCREENS, ACT = window.ACT, H = window.H, U = window.U, M = window.M;
  const S = () => window.S;
  const KEY = 'agap-pair', DEVKEY = 'agap-dev';
  const LOCK_MS = 5 * 60000;   // setup lock without activity
  const RUN = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);   // this page load (orders the host's states)
  const SHARED = ['batch', 'lock', 'waiting', 'history', 'power', 'battery', 'speed', 'cooling', 'machine', 'fault'];
  const VOLATILE = ['tSum', 'tN', 'notified', 'batNotified'];   // per-phone bookkeeping inside a batch

  let dev; try { dev = localStorage.getItem(DEVKEY); } catch (e) { }
  if (!dev) { dev = Math.random().toString(36).slice(2, 8); try { localStorage.setItem(DEVKEY, dev); } catch (e) { } }

  const P = (window.PAIR = { role: null, code: null, dev: dev, partner: null, online: false, seq: 0, pid: 0, ack: 0, pending: {}, cli: null, joined: false });
  P.active = () => !!P.role && S().scenario === 'shared';
  P.follower = () => P.role === 'guest' && P.active();
  P.partnerName = () => (P.partner && P.partner.name) || S().otherName || 'kasama';
  const topic = (k) => 'agap-proto-rovilc/v1/pair/' + P.code + '/' + k;

  /* ---------- wire format (lock owner is a device id, batch without per-phone bookkeeping) ---------- */
  function wire() {
    const s = S(), o = {};
    SHARED.forEach((k) => { o[k] = s[k] === undefined ? null : s[k]; });
    if (o.batch) { const b = Object.assign({}, o.batch); VOLATILE.forEach((k) => delete b[k]); o.batch = b; }
    o.battery = Math.round(o.battery || 0);
    const sm = window.MC && MC.sim;   // the host's chamber: the guest shows the same temperature and alerts
    if (sm) o.temp = { t: Math.round(sm.t * 10) / 10, l: !!sm.latched, o: sm.over > 0 ? 1 : 0, hw: !!sm.hw };
    if (o.lock) o.lock = { by: o.lock.by === 'me' ? dev : (o.lock.dev || (P.partner && P.partner.dev) || 'other'), name: o.lock.by === 'me' ? H.me() : s.otherName, at: o.lock.at };
    return o;
  }
  const toLocalLock = (l) => (l ? { by: l.by === dev ? 'me' : 'other', at: l.at, dev: l.by } : null);
  const view = () => { const s = S(); return JSON.parse(JSON.stringify({ batch: s.batch, lock: s.lock, waiting: s.waiting, power: s.power, history: s.history, battery: s.battery })); };

  // Comparable form of a shared field: ignores differences that are only cosmetic (lock display name,
  // record order), so the guest only re-sends real changes.
  function norm(k, v) {
    if (v == null) return 'null';
    if (k === 'lock') return JSON.stringify({ by: v.by, at: v.at });
    if (k === 'history') return JSON.stringify(v.map((r) => r.id + ':' + r.status).sort());
    if (k === 'battery') return String(Math.round(v));
    return JSON.stringify(v);
  }
  // Patch ids grow with time, so they keep increasing after a page reload.
  let pidSeq = 0;
  const newPid = () => Date.now() * 100 + (pidSeq = (pidSeq + 1) % 100);

  function mergeHistory(local, incoming) {
    const out = (incoming || []).slice(); const ids = new Set(out.map((r) => r.id));
    (local || []).forEach((r) => { if (!ids.has(r.id)) out.push(r); });
    return out.sort((a, b) => (+String(b.id).slice(1) || 0) - (+String(a.id).slice(1) || 0));
  }
  function setField(k, v, fromHost) {
    const s = S();
    if (k === 'lock') { if (v && v.name && v.by !== dev) s.otherName = v.name; s.lock = toLocalLock(v); return; }
    if (k === 'history') { s.history = mergeHistory(s.history, v); return; }
    if (k === 'batch') {
      if (!v) { s.batch = null; return; }
      const keep = s.batch && s.batch.startedAt === v.startedAt ? s.batch : {};
      const nb = Object.assign({}, v); VOLATILE.forEach((x) => { if (keep[x] !== undefined) nb[x] = keep[x]; });
      if (!fromHost && keep.h != null) nb.h = Math.max(keep.h, v.h || 0);   // the host's clock wins
      s.batch = nb; return;
    }
    s[k] = v;
  }

  /* ---------- events caused by the other phone ---------- */
  const cur = () => window.curScreen() || '';
  const isOn = (b) => !!(b && b.active);
  const SETUP = /^(SB2[89]|SB3[016]|11|S09|S11.*|ST_KINUKUHA)$/;
  const FREEHOME = /^SB(01|12|53|54|21|02|22|03)$/;
  const SB = window.SB;
  function events(prev, nxt) {
    const me = H.me(), other = P.partnerName(), at = cur();
    const pl = prev.lock, nl = nxt.lock, pb = prev.batch, nb = nxt.batch;
    // setup lock
    if (nl && nl.by === 'other' && (!pl || pl.by !== 'other')) {
      if (pl && pl.by === 'me') { if (SETUP.test(at)) { window.closeOverlay(); go('SB34'); } }
      else if (!isOn(nb)) {
        notify({ icon: 'lock', tone: 'warning', title: 'Nag-aayos si ' + other, desc: 'Maghintay muna bago magsimula ng batch.', go: 'SB21', cta: 'View' });
        if (FREEHOME.test(at)) go(SB.homeId(), { replace: true });
      }
    } else if (pl && pl.by === 'me' && !nl && !isOn(nb) && SETUP.test(at)) {   // my setup lock was released by the host (5 min without activity)
      window.closeOverlay(); go('SB32');
    } else if (pl && pl.by === 'other' && !nl && !isOn(nb)) {
      toast('Libre na ang makina', 'lock-open');
      if (FREEHOME.test(at)) go(SB.homeId(), { replace: true });
    }
    // batch started by the other phone
    if (!isOn(pb) && isOn(nb) && !SB.mine(nb)) {
      notify({ icon: 'fish', tone: 'info', title: 'Nagsimula ang pagpapatuyo', desc: U.fishName(nb.fish) + ' · sinimulan ni ' + nb.starter + '.', go: H.monitorId(), cta: 'Monitor' });
      if ((pl && pl.by === 'me') || SETUP.test(at)) { window.closeOverlay(); go('SB35'); }
      else if (FREEHOME.test(at)) go(SB.homeId(), { replace: true });
    }
    // batch ended
    if (isOn(pb) && !isOn(nb) && nxt.waiting) {
      const rec = nxt.waiting.rec || {};
      if (nxt.waiting.kind === 'done') {
        if (P.role === 'guest') SB.doneNav(rec);
      } else if (rec.reason === 'Emergency stop') {
        // the emergency screen is already shown on both phones
      } else if (rec.stoppedBy !== me) {
        const outage = /kuryente/i.test(rec.reason || '');
        if (outage && /^(18|19)$/.test(at)) { window.closeOverlay(); openOverlay('SB45'); }   // sheet over the outage screen: "Sumagot si … · Inihinto"
        else {
          notify(outage ? { icon: 'pause', tone: 'warning', title: 'Sumagot si ' + other, desc: 'Inihinto ang pagpapatuyo. Naka-save sa Rekord.', go: 'SB44', cta: 'View' }
            : { icon: 'pause', tone: 'warning', title: 'Inihinto ni ' + other, desc: U.fishName(rec.fish) + ' – huminto sa ' + H.kg(rec.final) + ' kg. Alisin ang isda.', go: 'SB08', cta: 'View' });
          if (/^SB(19|20|05|13|04)$|^1[5-9]|^2[0-3]$|^15A$|^ALT/.test(at)) { window.closeOverlay(); go(outage ? 'SB44' : 'SB08'); }
        }
      }
    }
    // fish removed by the other phone
    if (prev.waiting && !nxt.waiting && !isOn(nb)) {
      notify({ icon: 'circle-check', tone: 'good', title: 'Handa na ang makina', desc: 'Inalis ni ' + other + ' ang isda.', go: 'SB53', cta: 'View' });
      if (/^SB(07|08|23|24)$/.test(at)) { window.closeOverlay(); go(SB.homeId(), { replace: true }); }
    }
    // power
    if (prev.power === 'grid' && nxt.power === 'none') {
      notify(H.powerMsg('cut'));
    } else if (prev.power === 'none' && nxt.power === 'grid') {
      notify(H.powerMsg('back'));
    }
    // battery running low during an outage (the host's clock drains it; the guest is told here)
    if (P.role === 'guest' && nxt.power === 'none' && isOn(nb) && prev.battery > S().settings.batWarn && nxt.battery <= S().settings.batWarn)
      notify({ icon: 'battery-low', tone: 'warning', title: 'Mahina ang baterya', desc: Math.round(nxt.battery) + '% na lang. Tingnan ang kuryente.', go: 'ST_BATERYA', cta: 'View' });
    // heat source changed by the other phone during the batch
    if (isOn(pb) && isOn(nb) && pb.startedAt === nb.startedAt && pb.mode !== nb.mode) {
      notify({ icon: nb.mode === 'Electric' ? 'plug' : nb.mode === 'Solar' ? 'sun' : 'flame', tone: 'info', title: 'Sumagot si ' + other, desc: U.modeLabel(nb.mode) + ' na ang gamit sa pagpapatuyo.', go: H.monitorId(), cta: 'Monitor' });
      if (/^(18|19|ALT|ALT_SOLAR|20|23)$/.test(at)) { window.closeOverlay(); go(H.monitorId()); }
    }
    // progress milestones on the guest (the host gets them from its own clock)
    if (P.role === 'guest' && isOn(pb) && isOn(nb) && pb.startedAt === nb.startedAt) {
      const a = M.stage(pb), z = M.stage(nb);
      const msgs = { 1: ['25% na', 'scale'], 2: ['Kalahati na', 'chart-line'], 3: ['Malapit nang matuyo', 'droplets'] };
      if (z > a && msgs[z]) notify({ icon: msgs[z][1], tone: 'info', title: msgs[z][0], desc: 'Timbang ngayon: ' + H.kg(M.weight(nb)) + ' kg.', go: H.monitorId(), cta: 'Monitor' });
    }
  }

  function softRender(prev, now) {
    if (JSON.stringify(prev) === JSON.stringify(now)) return;
    const d = SC[window.curScreen()]; if (d && (d.live || d.nav) && !window.curOverlay()) window.rerender();
  }
  function applyTemp(t) {
    if (!t || !window.MC) return;
    const sm = MC.sim, wasL = sm.latched, wasW = sm.t >= MC.WARN, wasHw = sm.hw;
    sm.t = t.t; sm.latched = t.l; sm.over = t.o; sm.hw = t.hw;
    if (S().loggedIn) MC.alerts(wasL, sm.latched, wasW, sm.t >= MC.WARN, 'ok', 'ok', wasHw, sm.hw);
  }
  /* ---------- host: accept a guest patch ---------- */
  function onPatch(m) {
    if (m.pid <= P.ack) { publishState(true); return; }      // already applied: re-confirm
    const s = S(), prev = view(), set = m.set || {};
    Object.keys(set).forEach((k) => {
      if (SHARED.indexOf(k) < 0) return;
      const v = set[k];
      if (k === 'lock' && v && v.by !== dev && s.lock && s.lock.by === 'me') return;          // lock already mine
      if (k === 'batch' && v && v.active && isOn(s.batch) && s.batch.startedAt !== v.startedAt) return; // batch already running
      setField(k, v, false);
    });
    P.ack = m.pid; window.save();
    const now = view(); events(prev, now); softRender(prev, now);
    publishState(true);
  }
  /* ---------- guest: take the host's state ---------- */
  function onState(m) {
    guestPoll();   // send any local change not sent yet, so this state cannot overwrite it (it becomes pending)
    const prev = view(), st = m.s || {}, pd = P.pend;
    if (pd && (m.ack || 0) >= pd.pid) P.pend = null;                       // host has our latest change
    const held = P.pend && Date.now() - P.pend.first < 6000 ? new Set(P.pend.keys) : new Set();
    if (P.pend && !held.size) P.pend = null;                               // not confirmed in 6 s: host wins
    SHARED.forEach((k) => { if (!held.has(k) && k in st) setField(k, st[k], true); });
    applyTemp(st.temp);
    P.hostState = st; window.save();
    const now = view(); events(prev, now); softRender(prev, now);
  }

  let lastSent = '', lastNoClock = '', lastBeat = 0;
  function publishState(force) {
    if (!P.cli || !P.cli.ok || P.role !== 'host') return;
    const w = wire(), j = JSON.stringify(w), now = Date.now();
    const nc = JSON.stringify(Object.assign({}, w, { batch: w.batch && Object.assign({}, w.batch, { h: 0 }), battery: 0, temp: w.temp && Object.assign({}, w.temp, { t: 0 }) }));
    if (!force) {
      if (j === lastSent && now - lastBeat < 3000) return;
      if (nc === lastNoClock && now - lastBeat < 1000) return;   // only the clock/battery moved: at most 1 update/s
    }
    lastSent = j; lastNoClock = nc; lastBeat = now;
    P.cli.publish(topic('state'), JSON.stringify({ from: dev, run: RUN, seq: ++P.seq, ack: P.ack, s: w }));
  }
  // Guest: send every field that differs from the host's last state (a cumulative patch). It is re-sent
  // until the host confirms it, so a lost message or a reload cannot leave the phones out of step.
  function guestPoll() {
    if (!P.cli || !P.cli.ok || !P.joined || !P.hostState) return;
    const w = wire(), hs = P.hostState, set = {}, keys = [];
    SHARED.forEach((k) => { if (norm(k, w[k]) !== norm(k, hs[k])) { set[k] = w[k]; keys.push(k); } });
    if (!keys.length) { P.pend = null; return; }
    const sig = JSON.stringify(set), now = Date.now();
    if (P.pend && P.pend.sig === sig && now - P.pend.sent < 1200) return;
    if (P.pend && P.pend.sig === sig && now - P.pend.first >= 6000) return;   // gave up; host state wins
    const first = P.pend && P.pend.keys.join() === keys.join() ? P.pend.first : now;
    P.pend = { pid: newPid(), keys: keys, sig: sig, sent: now, first: first };
    P.cli.publish(topic('patch'), JSON.stringify({ from: dev, pid: P.pend.pid, set: set }));
  }
  function hello() {
    if (!P.cli || !P.cli.ok) return;
    // a guest that has not received the host's state yet keeps asking for it
    P.cli.publish(topic('hello'), JSON.stringify({ from: dev, role: P.role, name: S().loggedIn ? H.me() : null, need: P.role === 'guest' && !P.joined }));
  }

  /* ---------- facilitator / remote-controller events reach both phones ----------
     Machine events (outage, low battery, alarms…) run on the phone where they were triggered and are
     passed to the partner, which runs the same trigger. Clock controls only matter on the host. */
  const MACHINE = ['cut', 'back', 'lowbat', 'drop', 'emer', 'S06', 'S07', 'simOver', 'overFix', 'simHw'];
  const CLOCK = ['finish', 'skip1'];
  P.relayFac = (k) => {
    if (!P.active() || P.relaying || !P.cli || !P.cli.ok) return;
    if (MACHINE.indexOf(k) >= 0 || (CLOCK.indexOf(k) >= 0 && P.role === 'guest')) {
      const msg = JSON.stringify({ from: dev, k: k, id: Math.random().toString(36).slice(2) });
      P.cli.publish(topic('fac'), msg);
      setTimeout(() => { if (P.cli) P.cli.publish(topic('fac'), msg); }, 800);   // sent twice; receiver ignores repeats
    }
  };
  function runFac(k) {
    const F = window.FACTRIGGERS; P.relaying = true;
    try { if (F[k]) F[k](); else if (SC[k]) go(k); } finally { P.relaying = false; }
  }

  function onMessage(t, msg) {
    let m; try { m = JSON.parse(msg); } catch (e) { return; }
    if (!m || m.from === dev) return;
    if (t === topic('fac')) {
      P.facSeen = P.facSeen || new Set();
      if (P.facSeen.has(m.id)) return; P.facSeen.add(m.id);
      if (P.active()) runFac(m.k); return;
    }
    if (t === topic('hello')) {
      if (m.bye) {   // the other phone unlinked, reset or changed demo mode
        if (!P.role || m.role === P.role) return;
        P.leave(true); toast('The other phone left Shared Batch', 'smartphone', 4000);
        if (S().scenario === 'shared') { window.closeOverlay(); go('MODE'); }
        return;
      }
      const was = P.partner, now = Date.now();
      if (m.role === P.role) return;                                    // two hosts or two guests: ignore
      P.partner = { dev: m.from, name: m.name || (was && was.name) || null, at: now, role: m.role };
      if (P.partner.name && S().otherName !== P.partner.name && S().scenario === 'shared') { S().otherName = P.partner.name; window.save(); }
      if (P.partner.name && P.partner.name === H.me() && S().loggedIn && !P.sameWarned) { P.sameWarned = true; toast('Both phones use the same account. Log in as MangJuan on the joining phone.', 'info', 5000); }
      if (!was || P.lost) { P.lost = false; if (was) toast('Other phone reconnected', 'smartphone'); }
      if (P.role === 'host') { if (!was || m.need) publishState(true); }
      if (window.curScreen() === 'PAIR') window.rerender();
      return;
    }
    if (t === topic('patch') && P.role === 'host') return onPatch(m);
    if (t === topic('state') && P.role === 'guest') {
      if (P.partner) P.partner.at = Date.now();
      if (!P.joined) { P.joined = true; if (window.curScreen() === 'PAIR') window.rerender(); }
      // states can arrive out of order over the different relays: ignore one older than the last applied
      if (m.run && m.run === P.hostRun && m.seq <= P.hostSeq) return;
      P.hostRun = m.run; P.hostSeq = m.seq;
      if (S().scenario === 'shared') onState(m);
    }
  }

  function connect() {
    if (P.cli) P.cli.end();
    if (!window.MiniMQTT || !P.code) return;
    P.cli = new (window.MultiMQTT || window.MiniMQTT)({
      clientId: 'agap-pair-' + dev + '-' + Math.random().toString(36).slice(2, 6),
      onStatus: (on, n) => { P.online = on; P.relays = n || (on ? 1 : 0); if (window.curScreen() === 'PAIR') window.rerender(); },
      onConnect: () => { ['hello', 'state', 'patch', 'fac'].forEach((k) => P.cli.subscribe(topic(k))); hello(); if (P.role === 'guest') P.cli.publish(topic('hello'), JSON.stringify({ from: dev, role: 'guest', need: true, name: null })); },
      onMessage: onMessage
    });
  }
  P.start = (role, code) => {
    P.role = role; P.code = code; P.partner = null; P.joined = role === 'host'; P.hostState = null; P.pend = null; P.ack = 0; P.seq = 0;
    try { localStorage.setItem(KEY, JSON.stringify({ role: role, code: code })); } catch (e) { }
    connect();
  };
  P.leave = (silent) => {
    if (P.cli && P.cli.ok && P.role && !silent) {   // tell the other phone, then disconnect
      const c = P.cli, m = JSON.stringify({ from: dev, role: P.role, bye: true });
      c.publish(topic('hello'), m); setTimeout(() => { c.publish(topic('hello'), m); c.end(); }, 400);
    } else if (P.cli) P.cli.end();
    if (wl) { try { wl.release(); } catch (e) { } wl = null; } P.cli = null; P.role = null; P.code = null; P.partner = null; P.joined = false;
    try { localStorage.removeItem(KEY); } catch (e) { }
    if (S().scenario === 'shared') { S().otherName = 'kasama'; window.save(); }
  };

  setInterval(() => {
    if (!P.role) return;
    hello();
    if (P.partner && !P.lost && Date.now() - P.partner.at > 10000) { P.lost = true; toast('Lost connection to the other phone. Keep both screens on with the app open.', 'wifi-off', 4500); }
  }, 3000);
  setInterval(() => { if (!P.active()) return; if (P.role === 'host') { lockExpiry(); publishState(false); } else guestPoll(); }, 300);
  // The setup lock lasts 5 minutes without activity (each setup screen renews it), so a phone that walked
  // away or lost its connection cannot block the machine. The host's clock decides.
  function lockExpiry() {
    const s = S(), l = s.lock;
    if (!l || isOn(s.batch) || Date.now() - (l.at || 0) < LOCK_MS) return;
    s.lock = null; s.setupStep = null; window.save();
    if (l.by === 'me' && SETUP.test(cur())) { window.closeOverlay(); go('SB32'); }
    else { toast('Libre na ang makina', 'lock-open'); if (FREEHOME.test(cur())) go(SB.homeId(), { replace: true }); }
  }

  // Keep the screen on while linked: a sleeping host phone would pause the batch on both phones.
  let wl = null;
  async function wake() { try { if (P.role && navigator.wakeLock && !wl && document.visibilityState === 'visible') { wl = await navigator.wakeLock.request('screen'); wl.addEventListener('release', () => { wl = null; }); } } catch (e) { wl = null; } }
  document.addEventListener('visibilitychange', wake); setInterval(wake, 5000);

  // resume a pairing after a page reload
  try { const saved = JSON.parse(localStorage.getItem(KEY) || 'null'); if (saved && saved.role && /^\d{4}$/.test(saved.code)) { P.start(saved.role, saved.code); P.joined = saved.role === 'host'; } } catch (e) { }

  /* ---------- PAIR screen (from the demo picker) ---------- */
  // The host reuses its remote-controller code, so one code links the phones AND the controller.
  ACT.pairHost = () => { P.start('host', (window.REMOTE && /^\d{4}$/.test(window.REMOTE.code)) ? window.REMOTE.code : String(Math.floor(1000 + Math.random() * 9000))); window.rerender(); };
  ACT.pairJoin = () => { P.role = 'guest-entry'; P.entry = ''; window.rerender(); };
  ACT.pairKey = (k) => {
    if (k === 'del') P.entry = (P.entry || '').slice(0, -1);
    else if ((P.entry || '').length < 4) P.entry = (P.entry || '') + k;
    if (P.entry.length === 4 && k !== 'del') { P.start('guest', P.entry); P.joinAt = Date.now(); }
    window.rerender();
  };
  ACT.pairCancel = () => { P.leave(); go('MODE'); };
  ACT.pairGo = () => {
    ACT.pickMode('shared');
    S().loginUser = P.role === 'host' ? 'MangJun' : 'MangJuan'; window.save();   // demo accounts: host MangJun, joining phone MangJuan
    P.hostState = null; P.pend = null; P.joined = P.role === 'host';                // guest waits for the host's state
    if (P.role === 'guest' && P.cli && P.cli.ok) P.cli.publish(topic('hello'), JSON.stringify({ from: dev, role: 'guest', need: true, name: null }));
  };
  ACT.pairUnlink = () => { P.leave(); toast('Phones unlinked', 'smartphone'); window.facRender && window.facRender(); };

  const relayLine = () => '<div class="small center" style="opacity:.75">Relays connected: ' + (P.relays || 0) + ' of 3</div>';
  SC.PAIR = {
    name: '— Shared Batch: link 2 phones', light: true, back: () => ACT.pairCancel(), keys: { Escape: () => ACT.pairCancel() },
    raw: () => {
      const r = P.role, partner = P.partner && (P.role === 'guest' ? P.joined : true);
      let inner;
      if (!r) {
        inner = '<div class="center" style="font-size:1.5rem;font-weight:800">Shared Batch</div><div class="center" style="opacity:.9;margin-top:-6px">Link two phones</div>' +
          '<button class="opt" data-act="pairHost"><span class="pic">' + ic('smartphone', 26) + '</span><span><b class="h3" style="display:block">Host</b><span class="p muted small">Show a code on this phone.</span></span></button>' +
          '<button class="opt" data-act="pairJoin"><span class="pic">' + ic('users', 26) + '</span><span><b class="h3" style="display:block">Join</b><span class="p muted small">Enter the code from the host phone.</span></span></button>' +
          '<div class="small" style="opacity:.85;line-height:1.5">Both phones need internet. Host logs in as MangJun, the joining phone as MangJuan (PIN 123456).</div>';
      } else if (r === 'guest-entry' || (r === 'guest' && !P.joined)) {
        const e = r === 'guest' ? P.code : (P.entry || '');
        const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'];
        inner = '<div class="center" style="font-size:1.25rem;font-weight:800">Enter the code</div>' +
          '<div class="paircode">' + [0, 1, 2, 3].map((i) => '<span>' + (e[i] || '') + '</span>').join('') + '</div>' +
          (r === 'guest' ? '<div class="center pairstat">' + (P.online ? '<span class="spinner s"></span> Looking for the host…' : '<span class="spinner s"></span> Connecting to the internet…') + '</div>' + relayLine() +
            (P.joinAt && Date.now() - P.joinAt > 15000 ? '<div class="small center" style="opacity:.9;line-height:1.5">Host not found yet. Check the code, and keep the host phone\'s screen on with the app open.</div>' : '')
            : '<div class="pairpad">' + keys.map((k) => k ? '<button data-act="pairKey" data-arg="' + k + '">' + (k === 'del' ? ic('del', 22) : k) + '</button>' : '<span></span>').join('') + '</div>');
      } else if (r === 'host') {
        inner = '<div class="center" style="font-size:1.25rem;font-weight:800">This phone\'s code</div>' +
          '<div class="paircode big">' + P.code.split('').map((d) => '<span>' + d + '</span>').join('') + '</div>' +
          '<div class="center pairstat">' + (!P.online ? '<span class="spinner s"></span> Connecting to the internet…' : partner ? ic('circle-check', 20) + ' Other phone connected' : '<span class="spinner s"></span> Waiting for the other phone…') + '</div>' + relayLine() +
          '<div class="small center" style="opacity:.85;line-height:1.5">Use this same code in controller.html to control both phones.</div>';
      }
      if (P.role === 'guest' && P.joined) inner = '<div class="center pairstat" style="margin-top:40px">' + ic('circle-check', 22) + ' Connected to the host · code ' + P.code + '</div>';
      const ready = (P.role === 'host' && partner) || (P.role === 'guest' && P.joined);
      return '<div class="view modepick" style="position:absolute;inset:0;display:flex;flex-direction:column">' +
        '<div class="statusbar light"><span>Demo</span><span></span></div>' +
        '<div style="flex:1;overflow:auto;padding:24px 20px;display:flex;flex-direction:column;gap:16px">' + inner + '</div>' +
        '<div style="padding:0 20px 16px;display:flex;flex-direction:column;gap:10px">' +
        (ready ? '<button class="btn light" data-act="pairGo">Continue</button>' : '') +
        '<button class="btn ghostlight" data-act="pairCancel">' + (r ? 'Cancel' : 'Back') + '</button></div>' +
        '<div class="androidnav light"><button></button><button></button><button></button></div></div>';
    },
    live: true
  };
})();
