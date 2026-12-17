// §03 Digital Twin — 3D vehicle bound to live telemetry and the AI assessment.
import { el, icon, esc, $, $$, fmt, healthColor } from '../core/dom.js';
import { state, on } from '../core/state.js';
import { api, send } from '../core/net.js';
import { go } from '../core/router.js';
import { toast } from '../core/ui.js';
import { registerVoice, speak } from '../core/voice.js';
import { createViewer } from '../three/viewer.js';
import { PART_LABELS, COMP_NUM } from '../three/vehicle.js';
import { lineChart, gaugeSVG } from '../ui/charts.js';
import { COMPONENTS, COMPONENT_BY_ID, SENSORS, SENSOR_BY_ID, FAULTS, FAULT_BY_ID, FLEET, VEHICLE_TYPES, SIM, HEALTH_SENSORS } from '../../shared/catalog.js';
import { expected, residualZ } from '../../shared/features.js';
import { startGestures } from '../features/gestures.js';

let bundleP = null;
const bundle = () => (bundleP ||= fetch('/models/pdm.json').then(r => r.json()));

export async function mount(page, { params }) {
  let id = params[0] || [...(state.fleet?.vehicles || [])].sort((a, b) => a.hi - b.hi)[0]?.id || 'A01';
  let d = null, sel = null, selSensor = null, trendMode = 'raw', heat = true, gest = null;
  const meta = () => FLEET.find(v => v.id === id);

  page.innerHTML = `
  <div class="row wrap" style="margin-bottom:12px">
    <select class="input" data-veh style="width:auto;min-width:220px">${FLEET.map(v => `<option value="${v.id}">${v.name} · ${VEHICLE_TYPES[v.type].name}</option>`).join('')}</select>
    <span data-status></span><span class="mono dim" style="font-size:12px" data-sub></span>
    <span class="sp"></span>
    <button class="btn sm" data-cast>${icon('cast', 'sm')}Cast to phone AR</button>
    <a class="btn sm" data-dx>${icon('stethoscope', 'sm')}Diagnose</a>
    <a class="btn sm accent" data-proc>${icon('list-checks', 'sm')}Repair task</a>
  </div>
  <div class="twin">
    <section class="plate"><div class="viewport twin-vp" data-vp>
      <div class="vp-hud tl" data-fig>FIG 4 ·</div>
      <div class="vp-hud tr" data-hover></div>
      <div class="vp-hud bl" data-legend><span class="legend-inline"><span><i style="background:var(--ok)"></i>Healthy ≥75%</span><span><i style="background:var(--amber)"></i>Degraded</span><span><i style="background:var(--red)"></i>Critical &lt;45%</span></span></div>
      <div class="vp-tools">
        <button class="btn sm on" data-t="heat" title="Health heat-map (H)">${icon('flame', 'sm')}Heat</button>
        <button class="btn sm" data-t="xray" title="X-ray hull (X)">${icon('scan-eye', 'sm')}X-ray</button>
        <button class="btn sm" data-t="explode" title="Exploded view (E)">${icon('expand', 'sm')}Explode</button>
        <button class="btn sm on" data-t="labels" title="Callouts (L)">${icon('tag', 'sm')}Callouts</button>
        <button class="btn sm" data-t="engine" title="Run engine">${icon('power', 'sm')}Run</button>
        <button class="btn sm" data-t="reset" title="Reset view (R)">${icon('rotate-ccw', 'sm')}</button>
        <button class="btn sm" data-t="gesture" title="Hand-gesture control (webcam)">${icon('hand', 'sm')}Gesture</button>
        <button class="btn sm" data-t="full" title="Fullscreen">${icon('maximize', 'sm')}</button>
      </div>
    </div></section>
    <div class="twin-side">
      <section class="plate"><div class="plate-h"><h3>${icon('brain', 'sm')}AI assessment</h3><span class="fig" data-upd></span></div><div class="plate-b" data-assess></div></section>
      <section class="plate"><div class="plate-h"><h3>${icon('list-tree', 'sm')}Components</h3><span class="fig">CLICK TO INSPECT</span></div><div class="plate-b tight complist" data-comps></div></section>
    </div>
  </div>
  <section class="plate" style="margin-top:16px" data-compcard></section>
  <div class="grid g2" style="margin-top:16px">
    <section class="plate"><div class="plate-h"><h3>${icon('chart-line', 'sm')}<span data-sname>Sensor trend</span></h3><span class="tools"><div class="seg" data-tmode><button data-m="raw" class="on">Measured vs expected</button><button data-m="z">Residual z</button></div></span></div><div class="plate-b"><div data-trend></div><div class="fig-cap" style="margin-top:6px" data-tcap></div></div></section>
    <section class="plate"><div class="plate-h"><h3>${icon('heart-pulse', 'sm')}Health index</h3><span class="fig">FIG 6 · LAST 200 ENGINE-H</span></div><div class="plate-b"><div data-hi></div><div class="fig-cap" style="margin:10px 0 4px">Remaining useful life · 90% prediction band (hours)</div><div data-rul></div></div></section>
  </div>
  <div class="grid g2" style="margin-top:16px">
    <section class="plate"><div class="plate-h"><h3>${icon('lightbulb', 'sm')}Why the AI thinks so</h3><span class="fig">GRADIENT × INPUT ATTRIBUTION</span></div><div class="plate-b" data-explain></div></section>
    <section class="plate"><div class="plate-h"><h3>${icon('bar-chart-3', 'sm')}Fault probabilities</h3><span class="fig">MLP SOFTMAX · 10 CLASSES</span></div><div class="plate-b" data-probs></div></section>
  </div>`;

  const vp = $('[data-vp]', page);
  const viewer = createViewer(vp, {
    type: meta().type, hullNo: meta().hull,
    onPick: hit => { if (!hit || hit.comp === 'hull') { select(null); return; } select(hit.comp, hit.part); },
    onHover: h => { $('[data-hover]', page).innerHTML = h ? `<span class="tag ink">${esc(h.label)}</span>` : ''; },
  });

  // ---------- charts ----------
  const trend = lineChart($('[data-trend]', page), { series: [], height: 230, xFmt: v => v.toFixed(0) + 'h', xName: 'engine-h', xLabel: 'engine-hours relative to now' });
  const hiChart = lineChart($('[data-hi]', page), { series: [], height: 150, yMin: 0, yMax: 1, yFmt: v => Math.round(v * 100) + '%', xFmt: v => v.toFixed(0) + 'h', xName: 'engine-h', thresholds: [{ y: 0.75, label: 'PMC', kind: 'warn' }, { y: 0.4, label: 'NMC', kind: 'crit' }] });
  const rulChart = lineChart($('[data-rul]', page), { series: [], height: 150, yMin: 0, xFmt: v => v.toFixed(0) + 'h', yFmt: v => Math.round(v) + 'h', xName: 'engine-h', thresholds: [{ y: 30, label: 'NMC < 30 h', kind: 'crit' }] });

  // ---------- data ----------
  async function load(first = false) {
    try { d = await api.get(`/api/vehicles/${id}?n=400`); } catch { return; }
    if (first) { viewer.setType(d.type, d.hull); $('[data-veh]', page).value = id; }
    render();
  }

  function render() {
    if (!d) return;
    const a = d.assessment;
    $('[data-status]', page).innerHTML = `<span class="tag ${d.status.toLowerCase()}"><span class="dot ${d.status}"></span>${d.status}</span>`;
    $('[data-sub]', page).textContent = `${d.hull} · ${d.typeInfo.role} · ${d.hours} engine-h · ${d.climate} / ${d.mix}`;
    $('[data-fig]', page).textContent = `FIG 4 · ${d.name} · ${d.typeInfo.name}`;
    $('[data-upd]', page).textContent = 'UPDATED ' + fmt.time(Date.now());
    const fault = d.failed || (a.faulty ? a.top : null), F = fault ? FAULT_BY_ID[fault] : null;
    $('[data-dx]', page).href = `#/diagnose?vehicle=${id}`;
    const pb = $('[data-proc]', page);
    pb.classList.toggle('hidden', !F); if (F) pb.href = `#/procedure/${F.proc}?vehicle=${id}`;
    // 3D
    if (heat) viewer.model.setHeat(a.health); else viewer.model.setHeat(null);
    viewer.setHealthStates(a.health);
    if (!sel) viewer.model.highlight(F ? [F.comp] : []);
    // assessment card
    $('[data-assess]', page).innerHTML = `
      <div class="row" style="align-items:center;gap:14px">
        <div>${gaugeSVG(a.hi, { size: 130, label: 'HEALTH INDEX' })}</div>
        <dl class="kv grow"><dt>Status</dt><dd><b>${d.status}</b> · ${d.status === 'FMC' ? 'Fully mission capable' : d.status === 'PMC' ? 'Partially mission capable' : 'Not mission capable'}</dd>
          <dt>Anomaly</dt><dd class="mono">${a.anomaly.score.toFixed(2)}× threshold ${a.anomaly.alarm ? '<span class="tag warning" style="height:18px">ALARM</span>' : ''}</dd>
          <dt>RUL</dt><dd class="mono">${a.rul ? `${Math.round(a.rul.mean)} h <span class="dim">[${Math.round(a.rul.lo)}–${Math.round(a.rul.hi)}]</span>` : '> 300 h'}</dd></dl>
      </div>
      ${F ? `<div class="callout ${d.failed ? 'warning' : 'ai'}"><div class="ct">${icon(d.failed ? 'octagon-alert' : 'brain', 'sm')}${d.failed ? 'Functional failure' : 'AI prediction'}</div><p><b>${esc(F.name)}</b>${d.failed ? '' : ` — ${(a.topProb * 100).toFixed(0)}% confidence`}. ${esc(F.blurb)}</p></div>` :
        a.anomaly.alarm ? `<div class="callout caution"><div class="ct">${icon('triangle-alert', 'sm')}Unclassified anomaly</div><p>Residual pattern is abnormal but no fault signature is confident yet. Monitor and run diagnostics.</p></div>` :
        `<div class="callout note"><div class="ct">${icon('circle-check', 'sm')}Nominal</div><p>All sensor residuals are within the learned healthy envelope.</p></div>`}`;
    // component list
    $('[data-comps]', page).innerHTML = COMPONENTS.map(c => { const h = a.health[c.id]; return `<div class="comp-row ${sel === c.id ? 'on' : ''}" data-c="${c.id}"><span class="bal" style="${h < 0.45 ? 'background:var(--red);color:#fff;border-color:var(--red)' : h < 0.75 ? 'background:var(--amber);border-color:var(--amber)' : ''}">${COMP_NUM[c.id]}</span><span>${esc(c.name)}</span><div class="meter"><i style="width:${h * 100}%;background:${healthColor(h)}"></i></div><span class="v">${Math.round(h * 100)}%</span></div>`; }).join('');
    renderComp(); renderTrend(); renderHealth(); renderExplain(); renderProbs();
  }

  function renderComp() {
    const box = $('[data-compcard]', page);
    const cid = sel || (d.failed ? FAULT_BY_ID[d.failed].comp : d.assessment.faulty ? FAULT_BY_ID[d.assessment.top].comp : null);
    if (!cid) { box.innerHTML = `<div class="plate-b row"><span class="dim">${icon('mouse-pointer-click', 'sm')} Click a component in the 3D view or the list to inspect its sensors, health and maintenance tasks.</span></div>`; return; }
    const c = COMPONENT_BY_ID[cid], h = d.assessment.health[cid];
    const sens = SENSORS.filter(s => s.comp === cid && !s.op);
    const faults = FAULTS.filter(f => f.comp === cid);
    if (!selSensor || SENSOR_BY_ID[selSensor].comp !== cid) selSensor = sens[0]?.id || selSensor;
    const last = d.last;
    box.innerHTML = `<div class="plate-h"><h3><span class="pill-num">${COMP_NUM[cid]}</span>${esc(c.name)}</h3><span class="tag ${h >= 0.75 ? 'ok' : h >= 0.45 ? 'caution' : 'warning'}">${Math.round(h * 100)}% health</span><span class="tools"><button class="btn sm ghost" data-focus>${icon('focus', 'sm')}Focus</button><button class="btn sm ghost" data-castc>${icon('cast', 'sm')}Cast</button></span></div>
      <div class="plate-b grid" style="grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);gap:18px">
        <div class="col" style="gap:8px"><p style="margin:0">${esc(c.desc)}</p>
          <div class="fig-cap">Sub-assemblies</div><div class="chips">${c.parts.map(p => `<span class="chip" data-part="${cid}.${p}">${esc(PART_LABELS[cid + '.' + p] || p)}</span>`).join('')}</div>
          <div class="fig-cap">Failure modes & tasks</div>${faults.map(f => `<div class="row" style="justify-content:space-between;border-bottom:1px dashed var(--rule-2);padding:4px 0"><span>${esc(f.name)} <span class="mono dim" style="font-size:11px">${(d.assessment.probs[f.id] * 100).toFixed(1)}%</span></span><a class="btn sm" href="#/procedure/${f.proc}?vehicle=${id}">${f.proc}</a></div>`).join('') || '<span class="dim">—</span>'}
        </div>
        <div><div class="fig-cap" style="margin-bottom:6px">Live sensors · click for trend</div><div class="sensor-grid">${sens.map(s => {
          const v = last[s.id], st = s.warn == null ? '' : (s.low ? (v < s.crit ? 'crit' : v < s.warn ? 'warn' : '') : (v > s.crit ? 'crit' : v > s.warn ? 'warn' : ''));
          const z = d.assessment.meanZ[s.id];
          return `<div class="sensor ${st} ${selSensor === s.id ? 'on' : ''}" data-s="${s.id}"><div class="sn">${esc(s.name)}</div><div class="sv">${v.toFixed(s.dp)}<small>${s.unit}</small></div><div class="mono dim" style="font-size:10.5px">z̄ ${z >= 0 ? '+' : ''}${z.toFixed(2)}${s.warn != null ? ` · lim ${s.warn}` : ''}</div></div>`;
        }).join('') || '<span class="dim">No dedicated sensors.</span>'}</div></div>
      </div>`;
  }

  async function renderTrend() {
    const s = SENSOR_BY_ID[selSensor || 'egt'];
    $('[data-sname]', page).textContent = `${s.name} (${s.unit})`;
    const hist = d.history, n = hist.length, b = await bundle();
    const x = i => (i - (n - 1)) * SIM.DT_HOURS;
    if (trendMode === 'raw') {
      const meas = hist.map((r, i) => [x(i), r[s.id]]), exp = hist.map((r, i) => [x(i), expected(r, b.baseline)[s.id]]);
      const th = s.warn != null ? [{ y: s.warn, label: 'caution', kind: 'warn' }, { y: s.crit, label: 'critical', kind: 'crit' }] : [];
      trend.update({ series: [{ name: 'Measured', color: '--s1', data: meas, width: 1.5 }, { name: 'Expected (baseline model)', color: '--s2', data: exp, width: 1.5, dash: true }], thresholds: th, yMin: undefined, yMax: undefined, yFmt: v => (+v).toFixed(s.dp > 1 ? 1 : 0), tipY: v => (+v).toFixed(s.dp) + ' ' + s.unit });
      $('[data-tcap]', page).textContent = 'The baseline regression predicts each reading from rpm, load and ambient. A growing gap = degradation, not driving conditions.';
    } else {
      const si = HEALTH_SENSORS.indexOf(s.id), zs = hist.map(r => residualZ(r, b.baseline)[si]);
      const roll = zs.map((_, i) => { const w = zs.slice(Math.max(0, i - SIM.WINDOW + 1), i + 1); return w.reduce((p, q) => p + q, 0) / w.length; });
      trend.update({ series: [{ name: 'Rolling mean z (12 h)', color: '--s1', data: roll.map((v, i) => [x(i), v]), endDot: true }], thresholds: [{ y: 3, label: '+3σ', kind: 'warn' }, { y: -3, label: '−3σ', kind: 'warn' }], yFmt: v => (+v).toFixed(1), tipY: v => (+v).toFixed(2) + ' σ' });
      $('[data-tcap]', page).textContent = 'Residual in standard deviations of the healthy fleet. The AI features are the 12-hour mean and trend of this signal for all 16 sensors.';
    }
  }

  function renderHealth() {
    const n = d.history.length;
    const xs = h => (h.k - n) * SIM.DT_HOURS;
    const H = d.hiHistory.filter(h => xs(h) >= -200);
    hiChart.update({ series: [{ name: 'Health index', color: '--s3', data: H.map(h => [xs(h), h.hi]), endDot: true }] });
    const R = H.filter(h => h.rul != null);
    rulChart.update({ series: [{ name: 'Predicted RUL', color: '--s1', data: R.map(h => [xs(h), h.rul]), band: R.map(h => [xs(h), h.lo, h.up]), endDot: true }], xMin: H.length ? xs(H[0]) : undefined, xMax: 0 });
  }

  function renderExplain() {
    const a = d.assessment, ex = a.explain;
    const box = $('[data-explain]', page);
    if (!a.faulty || !ex) { box.innerHTML = `<p class="dim" style="margin:0">Attribution is shown when a fault class is predicted. Currently the classifier favours <b>${esc(FAULT_BY_ID[a.top].name)}</b> (${(a.topProb * 100).toFixed(0)}%).</p>${anomalyBars(a)}`; return; }
    const rows = Object.entries(ex).map(([s, v]) => ({ s, v: v.total, m: v.mean, t: v.trend })).sort((p, q) => Math.abs(q.v) - Math.abs(p.v)).slice(0, 7);
    const mx = Math.max(...rows.map(r => Math.abs(r.v))) || 1;
    box.innerHTML = `<p style="margin:0 0 8px;font-size:13.5px">Sensors pushing the prediction <b>towards ${esc(FAULT_BY_ID[a.top].name)}</b> (orange) or away from it (grey). Level = 12-h mean residual, trend = slope.</p>
      ${rows.map(r => `<div class="hbar ${r.v > 0 ? 'top' : ''}"><span class="name">${esc(SENSOR_BY_ID[r.s].name)}</span><div class="b"><i class="${r.v < 0 ? 'neg' : ''}" style="width:${(Math.abs(r.v) / mx) * 100}%"></i></div><span class="v">${r.v >= 0 ? '+' : '−'}${Math.abs(r.v).toFixed(2)}</span></div>`).join('')}
      ${anomalyBars(a)}`;
  }
  function anomalyBars(a) {
    const rows = Object.entries(a.anomaly.contrib).sort((p, q) => q[1] - p[1]).slice(0, 4);
    const tot = Object.values(a.anomaly.contrib).reduce((p, q) => p + Math.max(0, q), 0) || 1;
    return `<div class="fig-cap" style="margin:12px 0 4px">Anomaly-score share (Mahalanobis decomposition)</div>${rows.map(([s, v]) => `<div class="hbar"><span class="name">${esc(SENSOR_BY_ID[s].name)}</span><div class="b"><i style="width:${Math.max(0, v / tot) * 100}%;background:var(--s2)"></i></div><span class="v">${Math.round(Math.max(0, v / tot) * 100)}%</span></div>`).join('')}`;
  }
  function renderProbs() {
    const p = d.assessment.probs;
    $('[data-probs]', page).innerHTML = FAULTS.map(f => ({ f, p: p[f.id] })).sort((a, b) => b.p - a.p).map((r, i) => `<div class="hbar ${i === 0 && r.f.id !== 'NOM' ? 'top' : ''}"><span class="name">${esc(r.f.name)}</span><div class="b"><i style="width:${r.p * 100}%;${r.f.id === 'NOM' ? 'background:var(--ok)' : ''}"></i></div><span class="v">${(r.p * 100).toFixed(1)}%</span></div>`).join('') + `<p class="dim" style="font-size:12px;margin:8px 0 0">Classifier input: 32 features (12-h mean + trend of 16 residual z-scores). Test accuracy ${state.info?.model ? (state.info.model.accuracy * 100).toFixed(1) + '%' : '—'}.</p>`;
  }

  // ---------- selection ----------
  function select(comp, part) {
    sel = comp;
    viewer.setHotLabel(comp);
    viewer.model.highlight(comp ? [part && part !== comp ? part : comp] : []);
    if (comp) viewer.focus(part && part.includes('.') ? part : comp);
    if (comp) { const s = SENSORS.find(x => x.comp === comp && !x.op); if (s) selSensor = s.id; }
    if (d) { render(); }
  }

  // ---------- events ----------
  $('[data-veh]', page).onchange = e => { id = e.target.value; sel = null; history.replaceState(null, '', '#/twin/' + id); load(true); };
  $('[data-comps]', page).onclick = e => { const r = e.target.closest('[data-c]'); if (r) select(r.dataset.c === sel ? null : r.dataset.c); };
  page.addEventListener('click', e => {
    const s = e.target.closest('[data-s]'); if (s && s.closest('[data-compcard]')) { selSensor = s.dataset.s; renderComp(); renderTrend(); }
    const p = e.target.closest('[data-part]'); if (p) { viewer.model.highlight([p.dataset.part]); viewer.focus(p.dataset.part); }
    if (e.target.closest('[data-focus]')) viewer.focus(sel);
    if (e.target.closest('[data-castc]')) cast(sel);
  });
  $('[data-tmode]', page).onclick = e => { const b = e.target.closest('button'); if (!b) return; trendMode = b.dataset.m; $$('[data-tmode] button', page).forEach(x => x.classList.toggle('on', x === b)); renderTrend(); };
  const tool = async t => {
    const b = $(`[data-t=${t}]`, page), m = viewer.model;
    if (t === 'heat') { heat = !heat; b.classList.toggle('on', heat); m.setHeat(heat ? d?.assessment.health : null); $('[data-legend]', page).classList.toggle('hidden', !heat); }
    if (t === 'xray') { m.setXray(!m.xray); b.classList.toggle('on', m.xray); }
    if (t === 'explode') { m.setExplode(!m.explodeTarget); b.classList.toggle('on', !!m.explodeTarget); }
    if (t === 'labels') { const onl = !b.classList.contains('on'); viewer.setLabels(onl); b.classList.toggle('on', onl); }
    if (t === 'engine') { m.setEngineRunning(!m.running_); b.classList.toggle('on', m.running_); }
    if (t === 'reset') { select(null); m.setExplode(false); m.setXray(false); $$('[data-t=xray],[data-t=explode]', page).forEach(x => x.classList.remove('on')); viewer.frameAll(); }
    if (t === 'full') { if (document.fullscreenElement) document.exitFullscreen(); else vp.requestFullscreen?.(); }
    if (t === 'gesture') {
      if (gest) { gest.stop(); gest = null; b.classList.remove('on'); return; }
      b.classList.add('on');
      try {
        gest = await startGestures(vp, {
          onRotate: (dx, dy) => { const c = viewer.stage.controls; const off = c.object.position.clone().sub(c.target); const sph = new viewer.stage.THREE.Spherical().setFromVector3(off); sph.theta -= dx * 4; sph.phi = Math.max(0.2, Math.min(1.45, sph.phi - dy * 3)); off.setFromSpherical(sph); c.object.position.copy(c.target).add(off); },
          onZoom: k => { const c = viewer.stage.controls; const off = c.object.position.clone().sub(c.target).multiplyScalar(k); if (off.length() > 3 && off.length() < 30) c.object.position.copy(c.target).add(off); },
          onPalm: () => { m.setExplode(true); $('[data-t=explode]', page).classList.add('on'); },
          onFist: () => { m.setExplode(false); $('[data-t=explode]', page).classList.remove('on'); },
        });
        toast({ title: 'Gesture control on', body: 'Pinch and move to orbit · open palm = explode · fist = assemble.', level: 'signal' });
      } catch (err) { b.classList.remove('on'); gest = null; toast({ title: 'Gesture control unavailable', body: esc(err.message), level: 'caution' }); }
    }
  };
  $('.vp-tools', page).onclick = e => { const b = e.target.closest('[data-t]'); if (b) tool(b.dataset.t); };
  const key = e => { if (/input|select|textarea/i.test(document.activeElement?.tagName)) return; const k = { h: 'heat', x: 'xray', e: 'explode', l: 'labels', r: 'reset' }[e.key.toLowerCase()]; if (k && !e.ctrlKey && !e.metaKey) tool(k); };
  document.addEventListener('keydown', key);

  function cast(comp) {
    send({ type: 'cast', payload: { vehicle: id, comp: comp || null, label: `${d?.name || id}${comp ? ' · ' + COMPONENT_BY_ID[comp].name : ''}`, auto: true } });
    toast({ title: 'Cast to phones', body: 'Phones in AR Field Mode will load this vehicle' + (comp ? ' and highlight the component.' : '.'), level: 'signal' });
  }
  $('[data-cast]', page).onclick = () => cast(sel);

  const offVoice = registerVoice([
    { phrases: ['explode', 'exploded view', 'take apart'], label: 'explode', run: () => { viewer.model.setExplode(true); $('[data-t=explode]', page).classList.add('on'); } },
    { phrases: ['assemble', 'collapse', 'put together'], label: 'assemble', run: () => { viewer.model.setExplode(false); $('[data-t=explode]', page).classList.remove('on'); } },
    { phrases: ['x-ray', 'xray', 'x ray', 'see through'], label: 'x-ray', run: () => tool('xray') },
    { phrases: ['heat map', 'heatmap', 'health map'], label: 'heat map', run: () => tool('heat') },
    { phrases: ['reset view', 'reset'], label: 'reset view', run: () => tool('reset') },
    { phrases: ['start engine', 'engine on', 'run engine'], label: 'run engine', run: () => tool('engine') },
    { re: /^(?:show|select|focus|inspect)\s+(?:the\s+)?(.+)$/, label: 'show <component>', run: m => {
      const t = m[1]; const c = COMPONENTS.find(c => t.includes(c.name.toLowerCase().split(' ')[0]) || t.includes(c.id) || (c.id === 'aircleaner' && t.includes('air')) || (c.id === 'running' && /wheel|track|suspension/.test(t)) || (c.id === 'electrical' && /batter/.test(t)));
      if (c) { select(c.id); speak(`${c.name}. Health ${Math.round(d.assessment.health[c.id] * 100)} percent.`); }
    } },
    { phrases: ['status report', 'report status', 'what is wrong'], label: 'status report', run: () => { const a = d.assessment; speak(`${d.name} is ${d.status}. ${a.faulty ? `Predicted ${FAULT_BY_ID[a.top].name}, ${Math.round(a.topProb * 100)} percent. ${a.rul ? `Remaining life about ${Math.round(a.rul.mean)} hours.` : ''}` : 'No developing fault.'}`, { force: true }); } },
  ]);

  await load(true);
  let lastPoll = Date.now();
  const offF = on('fleet', () => { if (Date.now() - lastPoll > 2800) { lastPoll = Date.now(); load(); } });
  return () => { offF(); offVoice(); document.removeEventListener('keydown', key); gest?.stop(); trend.destroy(); hiChart.destroy(); rulChart.destroy(); viewer.dispose(); };
}
