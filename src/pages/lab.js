// §11 ML Lab — model cards, held-out evaluation, live what-if inference and in-browser retraining.
import { icon, esc, $, $$, fmt, debounce, healthColor } from '../core/dom.js';
import { state } from '../core/state.js';
import { lineChart, heatmapHTML, histHTML, gaugeSVG } from '../ui/charts.js';
import { loadEngine } from '../../shared/pdm.js';
import { readSensors, makeRng } from '../../shared/sim.js';
import { FAULTS, FAULT_IDS, FAULT_BY_ID, SENSOR_BY_ID, COMPONENTS, SIM } from '../../shared/catalog.js';

const CARDS = [
  ['A1', 'Physics baseline', 'Ridge regression per sensor on operating condition (rpm, load, ambient) → expected value; residual z-scores remove duty-cycle effects.', 'trained', 'line-chart'],
  ['A2', 'Anomaly detector', 'Mahalanobis distance of window-mean residuals vs healthy covariance; threshold at the 99th percentile of healthy windows.', 'trained', 'radar'],
  ['A3', 'Fault classifier', 'MLP (32 → 64 → 32 → 10, ReLU, softmax) on window features (residual means + trends). Adam, class-weighted cross-entropy.', 'trained', 'brain'],
  ['A4', 'RUL ensemble', 'Five bootstrapped MLP regressors; ensemble spread + calibrated floor gives a 90% prediction band.', 'trained', 'hourglass'],
  ['A5', 'Bayesian diagnosis', 'Naive-Bayes symptom/test knowledge base fused with A3 as soft evidence; tests ranked by expected information gain per minute.', 'probabilistic', 'git-branch'],
  ['A6', 'Knowledge tracing', 'Bayesian Knowledge Tracing (slip / guess / learn) per trainee skill; drives recommendations and certification.', 'probabilistic', 'graduation-cap'],
  ['A7', 'Inspection vision', 'On-device HSV colour segmentation + connected components to flag corrosion and leak candidates.', 'heuristic', 'scan-search'],
  ['A8', 'Vibration analytics', 'FFT, kurtosis, crest factor, band energies; novelty score vs a baseline the user records.', 'statistical', 'audio-waveform'],
  ['A9', 'Maintenance copilot', 'BM25 retrieval over the technical-manual corpus with citations; optional Claude generation grounded on retrieved passages.', 'retrieval', 'bot'],
];
const TAG = { trained: 'ok', probabilistic: 'olive', heuristic: 'caution', statistical: '', retrieval: 'ink' };

export async function mount(page) {
  const charts = [];
  let M = null, engine = null, worker = null;
  try { M = await (await fetch('/models/metrics.json')).json(); } catch { /* shown below */ }
  try { engine = await loadEngine(); } catch { /* shown below */ }
  if (!M || !engine) { page.innerHTML = `<div class="callout warning"><div class="ct">${icon('octagon-alert', 'sm')}Models missing</div><p>Run <code>npm run train</code> to build <code>public/models/</code>.</p></div>`; return () => {}; }
  const C = M.classifier, R = M.rul, A = M.anomaly;

  page.innerHTML = `
  <div class="grid g4" style="margin-bottom:16px">
    <div class="plate kpi"><span class="lab">${icon('target', 'sm')}Fault classifier</span><span class="val">${(C.accuracy * 100).toFixed(1)}<small>%</small></span><span class="sub">accuracy · macro-F1 ${(C.macroF1 * 100).toFixed(1)}% · held-out units</span></div>
    <div class="plate kpi"><span class="lab">${icon('hourglass', 'sm')}RUL error</span><span class="val">${R.rmse.toFixed(0)}<small>h RMSE</small></span><span class="sub">${R.rmseNear100.toFixed(0)} h when RUL ≤ 100 h · MAE ${R.mae.toFixed(0)} h</span></div>
    <div class="plate kpi"><span class="lab">${icon('shield-check', 'sm')}90% band coverage</span><span class="val">${(R.coverage90 * 100).toFixed(1)}<small>%</small></span><span class="sub">target 90% (calibrated)</span></div>
    <div class="plate kpi"><span class="lab">${icon('bell-ring', 'sm')}Early warning</span><span class="val">${Math.round(M.leadTime.anomalyMedianH)}<small>h</small></span><span class="sub">median lead before failure · FAR ${(A.falseAlarmRate * 100).toFixed(1)}%</span></div>
  </div>
  <div class="callout note" style="margin-bottom:16px"><div class="ct">${icon('database', 'sm')}Data</div><p>All models are trained on a physics-based run-to-failure simulator (${M.data.units} units, ${fmt.n ? fmt.n(M.data.trainWindows) : M.data.trainWindows} training windows, ${M.data.sensors} sensors, ${M.data.windowHours} h windows) and evaluated on <b>units never seen in training</b>. Trained ${new Date(M.trainedAt).toLocaleString()} in ${Math.round(M.seconds)} s.</p></div>

  <div class="shead"><span class="n">§11.1</span><h2>Model cards</h2><span class="rule"></span></div>
  <div class="grid g3" style="gap:12px">${CARDS.map(([id, name, desc, kind, ic]) => `<div class="plate mcard"><div class="plate-b"><div class="row" style="justify-content:space-between"><span class="mono" style="color:var(--signal-ink)">${id}</span><span class="tag ${TAG[kind]}">${kind}</span></div><h4 class="row" style="gap:8px;margin:6px 0">${icon(ic, 'sm')}${esc(name)}</h4><p style="margin:0;font-size:13.5px;color:var(--ink-2)">${esc(desc)}</p></div></div>`).join('')}</div>

  <div class="shead" style="margin-top:24px"><span class="n">§11.2</span><h2>Fault classifier · A3</h2><span class="rule"></span></div>
  <div class="grid" style="grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:16px" data-g>
    <section class="plate"><div class="plate-h"><h3>${icon('grid-3x3', 'sm')}Confusion matrix</h3><span class="fig">ROW-NORMALISED · TRUE ↓ PRED →</span></div><div class="plate-b" style="overflow:auto">${heatmapHTML(C.confusion, FAULT_IDS, FAULT_IDS, { title: 'true \\ pred' })}</div></section>
    <div class="col" style="gap:16px">
      <section class="plate"><div class="plate-h"><h3>${icon('bar-chart-3', 'sm')}Per-class F1</h3></div><div class="plate-b">${C.perClass.map(c => `<div class="band-row" style="grid-template-columns:150px 1fr 56px"><span>${esc(FAULT_BY_ID[c.id].name)}</span><div class="b"><i style="width:${c.f1 * 100}%;background:var(--s1)"></i></div><span class="mono" style="text-align:right">${(c.f1 * 100).toFixed(1)}%</span></div>`).join('')}</div></section>
      <section class="plate"><div class="plate-h"><h3>${icon('trending-down', 'sm')}Training curves</h3></div><div class="plate-b" data-c1></div></section>
    </div>
  </div>
  <div class="grid g2" style="margin-top:16px;gap:16px">
    <section class="plate"><div class="plate-h"><h3>${icon('list-ordered', 'sm')}Permutation importance</h3><span class="fig">ACCURACY DROP WHEN SHUFFLED</span></div><div class="plate-b">${C.importance.slice(0, 10).map(r => `<div class="band-row" style="grid-template-columns:170px 1fr 56px"><span>${esc(SENSOR_BY_ID[r.sensor]?.name || r.sensor)}</span><div class="b"><i style="width:${(r.drop / C.importance[0].drop) * 100}%;background:var(--s2)"></i></div><span class="mono" style="text-align:right">${(r.drop * 100).toFixed(1)}</span></div>`).join('')}</div></section>
    <section class="plate"><div class="plate-h"><h3>${icon('radar', 'sm')}Anomaly score distribution · A2</h3><span class="fig">D² / THRESHOLD</span></div><div class="plate-b">${histHTML(A.edges.slice(0, -1).map((e, i) => `${e.toFixed(1)}`), [{ name: 'Healthy windows', values: A.healthyHist, color: 'var(--s1)', norm: A.healthyHist.reduce((a, b) => a + b, 0) }, { name: 'Faulty windows (d ≥ 0.3)', values: A.faultyHist, color: 'var(--s3)', norm: A.faultyHist.reduce((a, b) => a + b, 0) }])}
      <div class="legend-inline" style="margin-top:6px"><span><i style="background:var(--s1)"></i>Healthy windows</span><span><i style="background:var(--s3)"></i>Faulty windows (d ≥ 0.3)</span></div><p class="mono dim" style="font-size:11px;margin:6px 0 0">False-alarm rate ${(A.falseAlarmRate * 100).toFixed(2)}% · detection at d = 0.3: ${(A.detectionRateAtD30 * 100).toFixed(0)}% · each histogram normalised to its own count</p></div></section>
  </div>

  <div class="shead" style="margin-top:24px"><span class="n">§11.3</span><h2>Remaining useful life · A4</h2><span class="rule"></span>
    <select class="input" data-trace style="width:auto">${R.traces.map((t, i) => `<option value="${i}">${esc(t.unit)} · ${esc(FAULT_BY_ID[t.fault]?.name || t.fault)}</option>`).join('')}</select></div>
  <div class="grid g2" style="gap:16px">
    <section class="plate"><div class="plate-h"><h3>${icon('activity', 'sm')}Prediction trace on a held-out unit</h3></div><div class="plate-b" data-c2></div></section>
    <section class="plate"><div class="plate-h"><h3>${icon('scatter-chart', 'sm')}Predicted vs true RUL</h3><span class="fig">TEST WINDOWS · DASHED = PERFECT</span></div><div class="plate-b" data-c3></div></section>
  </div>

  <div class="shead" style="margin-top:24px"><span class="n">§11.4</span><h2>What-if simulator</h2><span class="rule"></span><span class="mono dim" style="font-size:12px">live inference with the shipped model, in your browser</span></div>
  <div class="grid" style="grid-template-columns:340px minmax(0,1fr);gap:16px" data-g2>
    <section class="plate"><div class="plate-b col" style="gap:8px">
      <label class="fig-cap">Injected fault</label><select class="input" data-wf>${FAULTS.map(f => `<option value="${f.id}">${esc(f.name)}</option>`).join('')}</select>
      <div class="slider-row"><span>Damage d</span><input type="range" min="0" max="1.1" step="0.02" value="0.45" data-wd><output class="mono">0.45</output></div>
      <div class="slider-row"><span>Engine rpm</span><input type="range" min="700" max="2400" step="50" value="1700" data-wr><output class="mono">1700</output></div>
      <div class="slider-row"><span>Load</span><input type="range" min="0.05" max="1" step="0.05" value="0.55" data-wl><output class="mono">0.55</output></div>
      <div class="slider-row"><span>Ambient °C</span><input type="range" min="-10" max="48" step="1" value="24" data-wa><output class="mono">24</output></div>
      <div class="slider-row"><span>Sensor noise</span><input type="range" min="0" max="3" step="0.1" value="1" data-wn><output class="mono">1.0×</output></div>
      <button class="btn sm" data-reroll>${icon('dices', 'sm')}New noise sample</button>
      <p class="mono dim" style="font-size:11px;margin:0">A 24-sample (12 h) window is synthesised from the sensor physics, then scored by A1→A4 exactly as on the fleet.</p>
    </div></section>
    <section class="plate"><div class="plate-b" data-wout></div></section>
  </div>

  <div class="shead" style="margin-top:24px"><span class="n">§11.5</span><h2>Retrain in the browser</h2><span class="rule"></span></div>
  <section class="plate"><div class="plate-b">
    <div class="row wrap" style="gap:16px;align-items:flex-end">
      <label class="col" style="gap:4px"><span class="fig-cap">Units per fault</span><select class="input" data-rupf style="width:110px"><option>6</option><option selected>10</option><option>16</option></select></label>
      <label class="col" style="gap:4px"><span class="fig-cap">Hidden layers</span><select class="input" data-rarch style="width:130px"><option value="32,16">32 → 16</option><option value="64,32" selected>64 → 32</option><option value="128,64">128 → 64</option></select></label>
      <label class="col" style="gap:4px"><span class="fig-cap">Epochs</span><select class="input" data-rep style="width:90px"><option>6</option><option selected>12</option><option>20</option></select></label>
      <label class="col" style="gap:4px"><span class="fig-cap">Learning rate</span><select class="input" data-rlr style="width:100px"><option value="0.001">1e-3</option><option value="0.002" selected>2e-3</option><option value="0.005">5e-3</option></select></label>
      <button class="btn accent" data-rgo>${icon('play', 'sm')}Train</button><button class="btn hidden" data-rstop>${icon('square', 'sm')}Stop</button>
      <span class="sp"></span><span class="mono dim" style="font-size:12px" data-rstage>Runs in a Web Worker — the UI stays responsive.</span>
    </div>
    <div class="meter ticks" style="margin:12px 0"><i data-rbar style="width:0%"></i></div>
    <div class="grid g2" style="gap:16px"><div data-c4></div><div data-rres></div></div>
  </div></section>`;
  if (innerWidth < 1100) { $('[data-g]', page).style.gridTemplateColumns = 'minmax(0,1fr)'; $('[data-g2]', page).style.gridTemplateColumns = 'minmax(0,1fr)'; }

  // ---------- charts ----------
  charts.push(lineChart($('[data-c1]', page), { height: 200, series: [{ name: 'Training loss', color: '--s1', data: C.history.map(h => [h.e, h.loss]) }, { name: 'Validation loss', color: '--s3', dash: true, data: C.history.map(h => [h.e, h.val]) }], xName: 'epoch', xFmt: v => `${Math.round(v)}`, yFmt: v => v.toFixed(2), tipX: v => `epoch ${Math.round(v)}`, tipY: v => v.toFixed(4), xLabel: 'Epoch' }));
  const traceChart = lineChart($('[data-c2]', page), { height: 240, series: [], xFmt: v => `${Math.round(v)}`, yFmt: v => `${Math.round(v)}`, tipX: v => `true RUL ${Math.round(v)} h`, tipY: v => `${Math.round(v)} h`, xLabel: 'Window index along the unit’s life', yMin: 0 });
  charts.push(traceChart);
  const drawTrace = i => { const t = R.traces[i]; traceChart.update({ series: [{ name: 'True RUL', color: '--s3', dash: true, data: t.points.map((p, k) => [k, p.y]) }, { name: 'Predicted (90% band)', color: '--s1', data: t.points.map((p, k) => [k, p.p]), band: t.points.map((p, k) => [k, p.lo, p.hi]) }], tipX: k => `t ${Math.round(k)} · true ${Math.round(t.points[Math.round(k)]?.y ?? 0)} h` }); };
  drawTrace(0);
  $('[data-trace]', page).onchange = e => drawTrace(+e.target.value);
  charts.push(lineChart($('[data-c3]', page), { height: 240, diag: true, xMin: 0, yMin: 0, xMax: SIM.RUL_CAP, yMax: SIM.RUL_CAP * 1.1, series: [{ name: 'Test windows', color: '--s1', points: true, data: R.scatter.slice(0, 900) }], xFmt: v => `${Math.round(v)}`, yFmt: v => `${Math.round(v)}`, tipX: v => `true ${Math.round(v)} h`, tipY: v => `predicted ${Math.round(v)} h`, xLabel: 'True RUL (h)', legend: false }));

  // ---------- what-if ----------
  let seed = 7;
  const W = { fault: 'INJ', d: 0.45, rpm: 1700, load: 0.55, amb: 24, noise: 1 };
  $('[data-wf]', page).value = W.fault;
  function whatIf() {
    const rng = makeRng(seed), win = [];
    for (let k = 0; k < SIM.WINDOW; k++) {
      const cond = { rpm: W.rpm * (1 + 0.06 * rng.gauss()), load: Math.max(0.02, Math.min(1, W.load * (1 + 0.1 * rng.gauss()))), amb: W.amb + 0.6 * rng.gauss() };
      const dk = W.fault === 'NOM' ? 0 : Math.max(0, W.d - (SIM.WINDOW - 1 - k) * 0.002);
      win.push(readSensors(cond, W.fault === 'NOM' ? {} : { [W.fault]: dk }, rng, W.noise));
    }
    const a = engine.assess(win, { withExplain: true });
    const probs = FAULT_IDS.map(id => [id, a.probs[id]]).sort((x, y) => y[1] - x[1]);
    const ex = Object.entries(a.explain).sort((x, y) => Math.abs(y[1].total) - Math.abs(x[1].total)).slice(0, 6);
    const exMax = Math.max(1e-6, ...ex.map(e => Math.abs(e[1].total)));
    const correct = a.top === W.fault || (W.fault !== 'NOM' && W.d < SIM.DETECT_D && a.top === 'NOM');
    $('[data-wout]', page).innerHTML = `<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px">
      <div class="col" style="align-items:center;gap:6px">${gaugeSVG(a.hi, { size: 150, label: 'Health index', sub: a.status })}<span class="tag ${a.status.toLowerCase()}">${a.status}</span>
        <dl class="kv" style="width:100%"><dt>Anomaly</dt><dd class="mono">${a.anomaly.score.toFixed(2)}× thr ${a.anomaly.alarm ? '<span class="tag warning">ALARM</span>' : ''}</dd><dt>RUL</dt><dd class="mono">${a.rul ? `${Math.round(a.rul.mean)} h (${Math.round(a.rul.lo)}–${Math.round(a.rul.hi)})` : '— (no fault)'}</dd><dt>Verdict</dt><dd>${correct ? `<span class="tag ok">${icon('check', 'sm')}consistent</span>` : '<span class="tag caution">differs from injected</span>'}</dd></dl></div>
      <div><div class="fig-cap" style="margin-bottom:6px">Fault probabilities</div>${probs.slice(0, 6).map(([id, p], i) => `<div class="post-row ${i === 0 ? 'top' : ''}"><span class="rk">${i + 1}</span><span>${esc(FAULT_BY_ID[id].name)}</span><span class="v">${(p * 100).toFixed(1)}%</span><span></span><div class="pb"><i style="width:${p * 100}%"></i></div></div>`).join('')}</div>
      <div><div class="fig-cap" style="margin-bottom:6px">Why · gradient × input attribution</div>${ex.map(([s, v]) => `<div class="band-row" style="grid-template-columns:130px 1fr 52px"><span>${esc(SENSOR_BY_ID[s]?.name || s)}</span><div class="b"><i style="width:${(Math.abs(v.total) / exMax) * 100}%;background:${v.total >= 0 ? 'var(--s1)' : 'var(--s3)'}"></i></div><span class="mono" style="text-align:right">${v.total >= 0 ? '+' : ''}${v.total.toFixed(2)}</span></div>`).join('')}
        <div class="legend-inline" style="margin-top:6px"><span><i style="background:var(--s1)"></i>supports diagnosis</span><span><i style="background:var(--s3)"></i>argues against</span></div>
        <div class="fig-cap" style="margin:10px 0 4px">Component health</div>${COMPONENTS.map(c => `<div class="band-row" style="grid-template-columns:130px 1fr 44px"><span>${esc(c.name)}</span><div class="b"><i style="width:${a.health[c.id] * 100}%;background:${healthColor(a.health[c.id])}"></i></div><span class="mono" style="text-align:right">${Math.round(a.health[c.id] * 100)}</span></div>`).join('')}</div>
    </div>`;
  }
  const wi = debounce(whatIf, 40);
  const bind = (sel, key, fmtv) => { const inp = $(sel, page); inp.oninput = () => { W[key] = +inp.value; inp.nextElementSibling.textContent = fmtv(W[key]); wi(); }; };
  bind('[data-wd]', 'd', v => v.toFixed(2)); bind('[data-wr]', 'rpm', v => `${v}`); bind('[data-wl]', 'load', v => v.toFixed(2)); bind('[data-wa]', 'amb', v => `${v}`); bind('[data-wn]', 'noise', v => `${v.toFixed(1)}×`);
  $('[data-wf]', page).onchange = e => { W.fault = e.target.value; wi(); };
  $('[data-reroll]', page).onclick = () => { seed++; whatIf(); };
  whatIf();

  // ---------- retraining ----------
  const lossChart = lineChart($('[data-c4]', page), { height: 220, series: [], xFmt: v => `${Math.round(v)}`, yFmt: v => v.toFixed(2), tipX: v => `epoch ${Math.round(v)}`, tipY: v => v.toFixed(4), xLabel: 'Epoch', xMin: 1 });
  charts.push(lossChart);
  function stopWorker() { worker?.terminate(); worker = null; $('[data-rgo]', page).classList.remove('hidden'); $('[data-rstop]', page).classList.add('hidden'); }
  $('[data-rstop]', page).onclick = () => { stopWorker(); $('[data-rstage]', page).textContent = 'Stopped.'; };
  $('[data-rgo]', page).onclick = () => {
    stopWorker();
    const [h1, h2] = $('[data-rarch]', page).value.split(',').map(Number), upf = +$('[data-rupf]', page).value;
    const P = { upf, nom: upf * 2, seed: 1 + Math.floor(Math.random() * 999), stride: 8, h1, h2, epochs: +$('[data-rep]', page).value, lr: +$('[data-rlr]', page).value };
    const hist = [];
    worker = new Worker(new URL('../ml/worker.js', import.meta.url), { type: 'module' });
    $('[data-rgo]', page).classList.add('hidden'); $('[data-rstop]', page).classList.remove('hidden');
    $('[data-rres]', page).innerHTML = '';
    lossChart.update({ series: [] });
    worker.onmessage = ({ data: m }) => {
      const bar = $('[data-rbar]', page), st = $('[data-rstage]', page);
      if (m.type === 'stage') { st.textContent = `${m.stage}… ${m.t.toFixed(1)} s`; bar.style.width = `${(m.stage.startsWith('Training') ? 40 : m.stage.startsWith('Sim') ? m.p * 30 : 35)}%`; }
      if (m.type === 'data') $('[data-rres]', page).innerHTML = `<dl class="kv"><dt>Units</dt><dd class="mono">${m.units}</dd><dt>Windows</dt><dd class="mono">train ${m.train} · val ${m.val} · test ${m.test}</dd><dt>Network</dt><dd class="mono">${m.arch.join(' → ')}</dd></dl>`;
      if (m.type === 'epoch') { hist.push(m); bar.style.width = `${40 + m.p * 55}%`; st.textContent = `Epoch ${m.epoch}/${P.epochs} · loss ${m.loss.toFixed(4)} · ${m.t.toFixed(1)} s`; lossChart.update({ series: [{ name: 'Training loss', color: '--s1', data: hist.map(h => [h.epoch, h.loss]) }, { name: 'Validation loss', color: '--s3', dash: true, data: hist.map(h => [h.epoch, h.val]) }] }); }
      if (m.type === 'done') {
        bar.style.width = '100%'; st.textContent = `Done in ${m.t.toFixed(1)} s`; stopWorker();
        $('[data-rres]', page).insertAdjacentHTML('beforeend', `<div class="grid g2" style="margin-top:10px"><div class="kpi" style="padding:0"><span class="lab">Your model</span><span class="val">${(m.accuracy * 100).toFixed(1)}<small>%</small></span><span class="sub">macro-F1 ${(m.macroF1 * 100).toFixed(1)}%</span></div><div class="kpi" style="padding:0"><span class="lab">Shipped model</span><span class="val">${(C.accuracy * 100).toFixed(1)}<small>%</small></span><span class="sub">${M.data.units} units, full training</span></div></div>
          <p class="mono dim" style="font-size:11px">Smaller corpora train faster but generalise worse to unseen units — try 16 units per fault.</p>`);
      }
      if (m.type === 'error') { st.textContent = 'Error: ' + m.message; stopWorker(); }
    };
    worker.postMessage(P);
  };

  return () => { stopWorker(); charts.forEach(c => c.destroy()); };
}
