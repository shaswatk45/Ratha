// §01 Command — hero, live KPIs, AI pipeline, module map, alerts and device link.
import QRCode from 'qrcode';
import { el, icon, esc, $, fmt } from '../core/dom.js';
import { state, on } from '../core/state.js';
import { api } from '../core/net.js';
import { ROUTES, go } from '../core/router.js';
import { createViewer } from '../three/viewer.js';
import { VEHICLE_TYPES, FAULT_BY_ID } from '../../shared/catalog.js';

const MOD_DESC = {
  fleet: ['Live readiness board, AI fault predictions, RUL bands, bay scheduler and work orders.', ['AI', 'Live']],
  twin: ['Interactive 3D digital twin: health heat-map, X-ray, exploded view, sensor trends, explanations.', ['3D', 'AI']],
  diagnose: ['Bayesian troubleshooting fused with the ML classifier; next-best test by information gain.', ['AI', 'Voice']],
  academy: ['Skill mastery (Bayesian Knowledge Tracing), recommendations, certificates.', ['AI', 'Training']],
  challenge: ['Hidden-fault drill. Compete against the AI-optimal troubleshooting path.', ['Training', 'AI']],
  ar: ['Android WebXR placement, ArUco marker tracking and camera defect inspection.', ['AR', 'Phone']],
  vr: ['Walk a virtual maintenance hangar. WebXR headsets, Cardboard stereo or desktop.', ['VR', '3D']],
  vibration: ['Use the phone as a wireless accelerometer: live FFT, spectrogram, anomaly score.', ['Phone', 'AI']],
  instructor: ['Inject faults, cast content to phones, watch trainee progress and defect reports.', ['Live']],
  lab: ['Model cards, confusion matrix, RUL calibration, what-if explorer, in-browser retraining.', ['AI', 'ML']],
};

export async function mount(page) {
  page.innerHTML = `
  <section class="plate dark hero">
    <div class="hero-txt">
      <div class="hero-kicker">VR/AR Project · Defence Vehicle Systems</div>
      <div class="hero-mark">RATH<b>A</b></div>
      <div class="hero-title">AI-Assisted Augmented Reality Framework for Predictive Maintenance Training &amp; Fault Diagnosis</div>
      <p>Reality-Augmented Technical Health Assistant. A live fleet simulator streams telemetry into neural-network fault prediction; diagnosis, guided repair and training are delivered in 3D, on an Android phone in AR, and in a virtual maintenance bay.</p>
      <div class="hero-cta">
        <a class="btn accent lg" href="#/ar">${icon('scan-line')}Launch AR</a>
        <a class="btn primary lg" href="#/twin">${icon('box')}Digital twin</a>
        <a class="btn ghost lg" href="#/academy">${icon('graduation-cap')}Train</a>
      </div>
    </div>
    <div class="hero-vp viewport" data-vp>
      <div class="vp-hud tl" data-cap>FIG 1 · —</div>
      <div class="vp-hud br" data-cap2>DRAG TO ORBIT</div>
    </div>
    <div class="hero-strip">
      <div><b>WebXR AR</b>Hit-test placement 1:1 / tabletop</div>
      <div><b>Marker AR</b>ArUco tracking + POSIT pose</div>
      <div><b>VR bay</b>Headset · Cardboard · desktop</div>
      <div><b>Phone sensors</b>Accelerometer → live FFT</div>
      <div><b>Voice</b>Hands-free commands &amp; narration</div>
    </div>
  </section>

  <div class="grid g4" style="margin-top:16px" data-kpis></div>

  <section class="plate" style="margin-top:16px">
    <div class="plate-h"><h3>${icon('workflow', 'sm')}AI maintenance pipeline</h3><span class="fig">FIG 2 · DATA → DECISION → GUIDANCE</span></div>
    <div class="pipeline">
      ${[
        ['A0', 'Telemetry', '16 health + 3 operating sensors per vehicle at 2 Hz sim-time.'],
        ['A1', 'Baseline', 'Regression removes rpm/load/ambient effects → residual z-scores.'],
        ['A2', 'Anomaly', 'Mahalanobis distance flags abnormal residual patterns.'],
        ['A3', 'Fault ID', 'Neural classifier (MLP) names the developing fault mode.'],
        ['A4', 'RUL', '5-net ensemble predicts hours-to-failure with a 90% band.'],
        ['A5', 'Diagnosis', 'Bayesian reasoning + next-best test by information gain.'],
        ['A6', 'Guidance', '3D/AR procedure, voice, mastery tracking, work orders.'],
      ].map(([k, h, p]) => `<div class="pipe"><div class="k">${k}</div><h4>${h}</h4><p>${p}</p></div>`).join('')}
    </div>
  </section>

  <div class="shead" style="margin-top:26px"><span class="n">§</span><h2>Modules</h2><span class="rule"></span></div>
  <div class="modmap">${ROUTES.filter(r => !r.hidden && r.path).map(r => `
    <a class="mod ${['ar', 'vr', 'vibration'].includes(r.path) ? 'xr' : ''}" href="#/${r.path}">
      <div class="n">${icon(r.icon)}§${r.num}</div><h4>${esc(r.title)}</h4><p>${esc(MOD_DESC[r.path]?.[0] || '')}</p>
      <div class="badges">${(MOD_DESC[r.path]?.[1] || []).map(b => `<span class="tag ${b === 'AR' || b === 'VR' ? 'signal' : b === 'AI' ? 'olive' : ''}">${b}</span>`).join('')}</div>
    </a>`).join('')}</div>

  <div class="grid g2" style="margin-top:16px">
    <section class="plate"><div class="plate-h"><h3>${icon('siren', 'sm')}Live alerts</h3><span class="fig" data-acount></span></div><div class="plate-b feed" data-feed></div></section>
    <section class="plate"><div class="plate-h"><h3>${icon('smartphone', 'sm')}Connect your phone</h3><span class="fig">SAME WI-FI · HTTPS</span></div>
      <div class="plate-b"><div class="grid" style="grid-template-columns:150px 1fr;gap:16px;align-items:center">
        <div style="background:#fff;padding:8px;border:1px solid var(--rule)"><img data-qr alt="QR code for phone" style="width:100%;display:block"></div>
        <div class="col" style="gap:6px"><div class="mono" style="font-size:13px;word-break:break-all"><b data-url>…</b></div>
          <div class="muted" style="font-size:13px">Scan with the Android camera. Accept the self-signed certificate once, then pick <b>AR Field Mode</b> or <b>Phone Sensor Node</b>.</div>
          <div class="fig-cap" style="margin-top:6px">Connected devices</div><div data-devs class="mono" style="font-size:12px"></div></div>
      </div></div></section>
  </div>`;

  // ---- hero 3D ----
  const vp = $('[data-vp]', page);
  const types = ['APC', 'MBT', 'TRK'];
  let ti = 0;
  const viewer = createViewer(vp, { type: types[0], hullNo: '41A-2201', autoRotate: true, callouts: false, stageOpts: { fov: 30 } });
  viewer.stage.scene.fog = null;
  viewer.stage.controls.enableZoom = false;
  const cap = () => { $('[data-cap]', page).textContent = `FIG 1 · ${VEHICLE_TYPES[types[ti]].name} · ${VEHICLE_TYPES[types[ti]].role.toUpperCase()}`; };
  cap();
  let explodeTimer = setInterval(() => {
    const m = viewer.model;
    if (m.explodeTarget) { m.setExplode(false); m.setHeat(null); setTimeout(() => { ti = (ti + 1) % 3; viewer.setType(types[ti], ['41A-2201', '62B-0911', '18M-5502'][ti]); viewer.stage.scene.fog = null; cap(); }, 1400); }
    else { m.setExplode(true); m.setHeat({ engine: 0.9, turbo: 0.55, cooling: 0.3, aircleaner: 0.8, fuel: 0.85, transmission: 0.95, electrical: 0.7, hydraulics: 0.9, running: 0.95 }); }
  }, 6500);

  // ---- KPIs ----
  const kpis = $('[data-kpis]', page);
  const renderKpis = f => {
    if (!f) return;
    const faulty = f.vehicles.filter(v => v.faulty);
    const minRul = faulty.filter(v => v.rul).sort((a, b) => a.rul.mean - b.rul.mean)[0];
    kpis.innerHTML = `
      <div class="plate kpi"><span class="lab">${icon('shield-check', 'sm')}Fleet readiness</span><span class="val">${Math.round(f.readiness * 100)}<small>%</small></span><span class="sub">${f.vehicles.length} vehicles · sim +${f.simHours.toFixed(0)} h</span></div>
      <div class="plate kpi"><span class="lab">${icon('activity', 'sm')}Status</span><span class="val" style="font-size:34px;display:flex;gap:14px;align-items:baseline"><span style="color:var(--ok)">${f.counts.FMC}</span><span style="color:var(--amber)">${f.counts.PMC}</span><span style="color:var(--red)">${f.counts.NMC}</span></span><span class="sub">FMC · PMC · NMC</span></div>
      <div class="plate kpi"><span class="lab">${icon('brain', 'sm')}AI predictions</span><span class="val">${faulty.length}</span><span class="sub">${minRul ? `soonest: ${esc(minRul.name)} · ${Math.round(minRul.rul.mean)} h` : 'no developing faults'}</span></div>
      <div class="plate kpi"><span class="lab">${icon('target', 'sm')}Classifier accuracy</span><span class="val">${state.info?.model ? (state.info.model.accuracy * 100).toFixed(1) : '—'}<small>%</small></span><span class="sub">${state.info?.model ? `RUL band coverage ${(state.info.model.coverage90 * 100).toFixed(0)}% · false alarms ${(state.info.model.falseAlarmRate * 100).toFixed(1)}%` : 'held-out test set'}</span></div>`;
  };
  renderKpis(state.fleet);
  const offF = on('fleet', renderKpis);
  if (!state.info) api.get('/api/info').then(i => { state.info = i; renderKpis(state.fleet); qr(); });

  // ---- alerts ----
  const feed = $('[data-feed]', page);
  const renderAlerts = list => {
    $('[data-acount]', page).textContent = `${list.length} EVENTS`;
    feed.innerHTML = list.slice(0, 30).map(a => `<div class="feed-item"><span class="lv ${a.level}"></span><div><b class="cond up" style="letter-spacing:.06em">${esc(a.name)}</b> — ${esc(a.text)}</div><span class="t">+${a.simHours.toFixed(0)}h</span></div>`).join('') || '<div class="empty">No alerts yet — the simulator will raise them as faults develop.</div>';
  };
  renderAlerts(state.alerts);
  const offA = on('alerts', renderAlerts);
  feed.onclick = e => { const i = e.target.closest('.feed-item'); if (!i) return; const a = state.alerts[[...feed.children].indexOf(i)]; if (a) go('twin/' + a.vehicle); };

  // ---- phone QR + presence ----
  async function qr() {
    const url = state.info?.phoneUrl;
    $('[data-url]', page).textContent = url || 'No LAN address detected';
    if (url) $('[data-qr]', page).src = await QRCode.toDataURL(url, { margin: 1, width: 300, color: { dark: '#1E2117', light: '#ffffff' } });
  }
  if (state.info) qr();
  const renderDevs = list => { $('[data-devs]', page).innerHTML = (list || []).map(d => `<div>${icon(d.device === 'phone' ? 'smartphone' : 'monitor', 'sm')} ${esc(d.name)} · <span class="dim">${esc(d.page || '—')}</span></div>`).join('') || '<span class="dim">none</span>'; };
  renderDevs(state.presence);
  const offP = on('presence', renderDevs);

  return () => { clearInterval(explodeTimer); offF(); offA(); offP(); viewer.dispose(); };
}
