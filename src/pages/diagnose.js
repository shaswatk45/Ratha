// §04 AI Diagnostics — Bayesian troubleshooting fused with the ML fault classifier.
import { el, icon, esc, $, $$, fmt } from '../core/dom.js';
import { state } from '../core/state.js';
import { api } from '../core/net.js';
import { go } from '../core/router.js';
import { toast, modal } from '../core/ui.js';
import { registerVoice, speak, dictate, voiceSupported } from '../core/voice.js';
import { FLEET, FAULT_BY_ID, VEHICLE_TYPES, COMPONENT_BY_ID } from '../../shared/catalog.js';
import { SYMPTOMS, TESTS, PRIORS, SYMPTOM_BY_ID, TEST_BY_ID } from '../../shared/knowledge.js';
import { Diagnoser, DX_FAULTS, entropy, parseSymptoms, oracle } from '../../shared/diagnosis.js';

const CONFIDENT = 0.85;

export async function mount(page, { query }) {
  let vehicle = query.vehicle || '', mlOn = true, mlWeight = 0.8, view = 'fused', sortBy = 'efficiency', vdata = null;
  let dx = new Diagnoser();
  const skipped = new Set();
  const bestQ = () => { const post = dx.posterior(); return SYMPTOMS.filter(s => !dx.evidence.has(s.id) && !skipped.has(s.id)).map(s => ({ symptom: s, ...dx.eig(s.id, post) })).sort((a, b) => b.gain - a.gain)[0] || null; };

  page.innerHTML = `
  <div class="dx">
    <div class="col" style="gap:16px">
      <section class="plate"><div class="plate-h"><h3>${icon('truck', 'sm')}Vehicle & ML evidence</h3></div><div class="plate-b col">
        <select class="input" data-veh><option value="">Walk-in complaint · no telemetry</option>${FLEET.map(v => `<option value="${v.id}">${v.name} · ${VEHICLE_TYPES[v.type].name}</option>`).join('')}</select>
        <div data-mlbox></div>
      </div></section>
      <section class="plate"><div class="plate-h"><h3>${icon('message-square-text', 'sm')}Operator complaint</h3><span class="fig">NLP → SYMPTOMS</span></div><div class="plate-b col">
        <textarea class="input" rows="3" data-text placeholder="e.g. “Losing power on hills, black smoke, no overheating”"></textarea>
        <div class="row"><button class="btn sm primary" data-parse>${icon('sparkles', 'sm')}Extract symptoms</button>${voiceSupported ? `<button class="btn sm" data-mic>${icon('mic', 'sm')}Dictate</button>` : ''}<span class="sp"></span><span class="mono dim" style="font-size:11px" data-parsed></span></div>
      </div></section>
      <section class="question" data-q></section>
      <section class="plate"><div class="plate-h"><h3>${icon('list-checks', 'sm')}Symptoms</h3><span class="fig">CLICK: YES → NO → UNKNOWN</span></div><div class="plate-b chips" data-chips></div></section>
    </div>
    <div class="col" style="gap:16px">
      <section class="plate"><div class="plate-h"><h3>${icon('git-branch', 'sm')}Differential diagnosis</h3><span class="tools"><div class="seg" data-view><button data-v="fused" class="on">Fused</button><button data-v="kb">Knowledge</button><button data-v="ml">ML only</button></div></span></div>
        <div class="plate-b"><div data-post></div><div class="row" style="margin-top:12px;gap:18px" data-conf></div></div></section>
      <section class="plate"><div class="plate-h"><h3>${icon('history', 'sm')}Reasoning trace</h3><span class="tools"><button class="btn sm ghost" data-reset>${icon('rotate-ccw', 'sm')}Reset</button></span></div><div class="plate-b trace" data-trace></div></section>
    </div>
    <div class="col" style="gap:16px">
      <section class="plate"><div class="plate-h"><h3>${icon('flask-conical', 'sm')}Next best test</h3><span class="tools"><div class="seg" data-sort><button data-s="efficiency" class="on">Bits / min</button><button data-s="information">Bits</button></div></span></div>
        <div class="plate-b col" data-tests></div></section>
    </div>
  </div>
  <div data-verdict style="margin-top:16px"></div>`;

  // ---------- ML evidence ----------
  async function loadVehicle() {
    vdata = null;
    if (vehicle) { try { vdata = await api.get('/api/vehicles/' + vehicle + '?n=48'); } catch { vdata = null; } }
    applyML(); renderML(); render();
  }
  function applyML() {
    dx.mlWeight = mlWeight;
    dx.setML(vdata && mlOn ? Object.fromEntries(DX_FAULTS.map(f => [f, vdata.assessment.probs[f] || 0])) : null);
  }
  function renderML() {
    const box = $('[data-mlbox]', page);
    if (!vdata) { box.innerHTML = `<p class="dim" style="margin:0;font-size:13px">Select a fleet vehicle to fuse its live classifier output as soft evidence.</p>`; return; }
    const a = vdata.assessment, top = DX_FAULTS.map(f => [f, a.probs[f]]).sort((p, q) => q[1] - p[1]).slice(0, 3);
    box.innerHTML = `<div class="row"><span class="tag ${vdata.status.toLowerCase()}">${vdata.status}</span><span class="mono" style="font-size:12px">NOM ${(a.probs.NOM * 100).toFixed(0)}% · ${top.map(([f, p]) => `${f} ${(p * 100).toFixed(0)}%`).join(' · ')}</span></div>
      <label class="row" style="gap:8px;font-size:13px;margin-top:8px"><input type="checkbox" data-mlon ${mlOn ? 'checked' : ''}> Fuse ML prediction</label>
      <div class="slider-row" style="grid-template-columns:90px 1fr 40px;margin-top:4px"><span class="fig-cap">ML weight</span><input type="range" min="0" max="1.5" step="0.05" value="${mlWeight}" data-w><output class="mono">${mlWeight.toFixed(2)}</output></div>`;
    $('[data-mlon]', box).onchange = e => { mlOn = e.target.checked; applyML(); render(); };
    $('[data-w]', box).oninput = e => { mlWeight = +e.target.value; box.querySelector('output').textContent = mlWeight.toFixed(2); applyML(); render(); };
  }

  // ---------- rendering ----------
  function render() {
    const views = dx.views();
    const post = view === 'ml' ? views.ml : views[view];
    const box = $('[data-post]', page);
    if (!post) { box.innerHTML = '<div class="empty">No ML evidence — select a vehicle with telemetry.</div>'; }
    else {
      const rows = DX_FAULTS.map(f => ({ f, p: post[f] })).sort((a, b) => b.p - a.p);
      box.innerHTML = rows.map((r, i) => `<div class="post-row ${i === 0 ? 'top' : ''}"><span class="rk">${i + 1}</span><span>${esc(FAULT_BY_ID[r.f].name)}</span><span class="v">${(r.p * 100).toFixed(1)}%</span><span></span><div class="pb"><i style="width:${r.p * 100}%"></i><s style="left:${PRIORS[r.f] * 100}%" title="prior ${(PRIORS[r.f] * 100).toFixed(0)}%"></s></div></div>`).join('') + `<div class="fig-cap" style="margin-top:6px">Tick = prior frequency · single-fault Bayesian model</div>`;
    }
    const c = dx.confidence(), H = entropy(dx.posterior()), H0 = entropy(PRIORS);
    $('[data-conf]', page).innerHTML = `<div class="kpi" style="padding:0"><span class="lab">Entropy</span><span class="val" style="font-size:30px">${H.toFixed(2)}<small>bits</small></span><span class="sub">from ${H0.toFixed(2)} at start</span></div>
      <div class="kpi" style="padding:0"><span class="lab">Top margin</span><span class="val" style="font-size:30px">${(c.margin * 100).toFixed(0)}<small>pts</small></span><span class="sub">${esc(FAULT_BY_ID[c.top.id].name)}</span></div>
      <div class="kpi" style="padding:0"><span class="lab">Test time</span><span class="val" style="font-size:30px">${dx.usedMinutes()}<small>min</small></span><span class="sub">${[...dx.evidence.keys()].filter(k => TEST_BY_ID[k]).length} tests run</span></div>`;
    renderChips(); renderQuestion(); renderTests(); renderTrace(); renderVerdict();
  }

  function renderChips() {
    $('[data-chips]', page).innerHTML = SYMPTOMS.map(s => { const v = dx.get(s.id); return `<span class="chip ${v === true ? 'yes' : v === false ? 'no' : ''}" data-sym="${s.id}">${icon(s.icon, 'sm')}${esc(s.label)}</span>`; }).join('');
  }
  function renderQuestion() {
    const q = bestQ(), box = $('[data-q]', page);
    if (!q || q.gain < 0.02 || dx.confidence().top.p >= CONFIDENT) { box.innerHTML = `<span class="k">Guided interview</span><span class="q">${dx.confidence().top.p >= CONFIDENT ? 'Confident enough — confirm with the recommended test or proceed to repair.' : 'No further symptom questions would help. Run the next best test.'}</span>`; return; }
    box.innerHTML = `<span class="k">Guided interview · ask the crew · ${q.gain.toFixed(2)} bits</span><span class="q">${icon(q.symptom.icon)} Is there: ${esc(q.symptom.label.toLowerCase())}?</span>
      <div class="row"><button class="btn sm accent" data-ans="1">${icon('check', 'sm')}Yes</button><button class="btn sm" style="--bg:transparent;--fg:#E6DEC6;border-color:rgba(230,222,198,.3)" data-ans="0">${icon('x', 'sm')}No</button><button class="btn sm" style="--bg:transparent;--fg:#A6A488;border-color:rgba(230,222,198,.15)" data-ans="skip">Skip</button></div>`;
    box.dataset.sym = q.symptom.id;
  }
  function renderTests() {
    const ranked = dx.rankTests(sortBy);
    $('[data-tests]', page).innerHTML = ranked.slice(0, 6).map((r, i) => `<div class="test-card ${i === 0 ? 'best' : ''}">
      <div class="row" style="justify-content:space-between"><h5>${esc(r.test.name)}</h5>${i === 0 ? '<span class="tag signal">Best</span>' : ''}</div>
      <div class="meta"><span>${icon('timer', 'sm')} ${r.test.mins} min</span><span>${icon('sigma', 'sm')} ${r.gain.toFixed(3)} bits</span><span>${(r.perMin * 60).toFixed(2)} bits/h</span><span>P(+) ${(r.pPos * 100).toFixed(0)}%</span></div>
      <div class="mono dim" style="font-size:11px">${icon('wrench', 'sm')} ${esc(r.test.tool)} · + ${esc(r.test.pos)}</div>
      <div class="row" style="gap:6px;margin-top:4px"><button class="btn sm" data-test="${r.test.id}" data-v="1">${icon('plus', 'sm')}Positive</button><button class="btn sm" data-test="${r.test.id}" data-v="0">${icon('minus', 'sm')}Negative</button>${vehicle ? `<button class="btn sm ghost" data-sim="${r.test.id}" title="Simulate the outcome on the live twin (uses simulator ground truth)">${icon('dices', 'sm')}Sim</button>` : ''}</div></div>`).join('') || '<div class="empty">All tests recorded.</div>';
  }
  function renderTrace() {
    $('[data-trace]', page).innerHTML = dx.trace.slice().reverse().map(t => {
      const o = SYMPTOM_BY_ID[t.id] || TEST_BY_ID[t.id]; const r = Object.entries(t.post).sort((a, b) => b[1] - a[1])[0];
      return `<div><span class="${t.value ? 'pos' : t.value === false ? 'neg' : 'dim'}">${t.value ? '＋' : t.value === false ? '－' : '○'}</span><span class="grow">${esc(o.label || o.name)}${t.note ? ` <span class="dim">(${esc(t.note)})</span>` : ''}</span><span class="dim">→ ${r[0]} ${(r[1] * 100).toFixed(0)}%</span></div>`;
    }).join('') || '<span class="dim">Evidence you record appears here with its effect on the leading hypothesis.</span>';
  }
  function renderVerdict() {
    const c = dx.confidence(), box = $('[data-verdict]', page);
    if (c.top.p < CONFIDENT) { box.innerHTML = ''; return; }
    const F = FAULT_BY_ID[c.top.id];
    box.innerHTML = `<div class="verdict plate"><div class="stamp">${(c.top.p * 100).toFixed(0)}%</div>
      <div><div class="fig-cap">Diagnosis · ${c.top.p >= 0.95 ? 'confirmed' : 'probable'}</div><div class="vname" style="font-size:26px">${esc(F.name)}</div><div class="muted" style="font-size:13.5px">${esc(F.blurb)}</div></div>
      <div class="col" style="gap:6px"><a class="btn accent" href="#/procedure/${F.proc}${vehicle ? '?vehicle=' + vehicle : ''}">${icon('list-checks', 'sm')}Repair · ${F.proc}</a>
        <div class="row" style="gap:6px">${vehicle ? `<a class="btn sm" href="#/twin/${vehicle}">${icon('box', 'sm')}Twin</a><button class="btn sm" data-wo>${icon('clipboard-plus', 'sm')}Work order</button>` : ''}<button class="btn sm" data-report>${icon('file-text', 'sm')}Report</button></div></div></div>`;
  }

  function record(id, v, note) {
    dx.observe(id, v, note);
    render();
    const c = dx.confidence();
    if (c.top.p >= CONFIDENT && !record.spoken) { record.spoken = true; speak(`Diagnosis: ${FAULT_BY_ID[c.top.id].name}, ${Math.round(c.top.p * 100)} percent.`); }
  }

  // ---------- events ----------
  $('[data-veh]', page).value = vehicle;
  $('[data-veh]', page).onchange = e => { vehicle = e.target.value; loadVehicle(); };
  $('[data-view]', page).onclick = e => { const b = e.target.closest('button'); if (!b) return; view = b.dataset.v; $$('[data-view] button', page).forEach(x => x.classList.toggle('on', x === b)); render(); };
  $('[data-sort]', page).onclick = e => { const b = e.target.closest('button'); if (!b) return; sortBy = b.dataset.s; $$('[data-sort] button', page).forEach(x => x.classList.toggle('on', x === b)); renderTests(); };
  $('[data-chips]', page).onclick = e => { const c = e.target.closest('[data-sym]'); if (!c) return; const v = dx.get(c.dataset.sym); record(c.dataset.sym, v === undefined ? true : v === true ? false : null); };
  $('[data-q]', page).onclick = e => { const b = e.target.closest('[data-ans]'); if (!b) return; const id = $('[data-q]', page).dataset.sym; if (b.dataset.ans === 'skip') { skipped.add(id); dx.trace.push({ id, value: null, note: 'unknown', post: dx.posterior() }); render(); return; } record(id, b.dataset.ans === '1', 'crew'); };
  $('[data-tests]', page).onclick = async e => {
    const b = e.target.closest('[data-test]'); if (b) return record(b.dataset.test, b.dataset.v === '1', 'technician');
    const s = e.target.closest('[data-sim]');
    if (s) {
      const t = await api.get('/api/vehicles/' + vehicle + '?n=24&truth=1');
      const dmg = Object.entries(t.truth.damage).sort((a, b) => b[1] - a[1])[0];
      const truth = dmg && dmg[1] > 0.05 ? dmg[0] : null;
      const v = truth ? oracle(s.dataset.sim, truth) : Math.random() < 0.04;
      record(s.dataset.sim, v, 'simulated on twin');
      toast({ title: `${TEST_BY_ID[s.dataset.sim].name}`, body: v ? esc(TEST_BY_ID[s.dataset.sim].pos) : esc(TEST_BY_ID[s.dataset.sim].neg), level: v ? 'caution' : 'ok', timeout: 3500 });
    }
  };
  $('[data-reset]', page).onclick = () => { dx = new Diagnoser(); skipped.clear(); record.spoken = false; applyML(); render(); };
  const parse = () => {
    const found = parseSymptoms($('[data-text]', page).value);
    found.forEach(f => dx.observe(f.id, f.present, `“${f.phrase}”`));
    $('[data-parsed]', page).textContent = found.length ? `${found.length} symptom${found.length > 1 ? 's' : ''} extracted` : 'nothing recognised';
    render();
  };
  $('[data-parse]', page).onclick = parse;
  const mic = $('[data-mic]', page);
  if (mic) mic.onclick = async () => { mic.classList.add('on'); try { const t = await dictate({ onInterim: s => ($('[data-text]', page).value = s) }); if (t) parse(); } catch { /* denied */ } mic.classList.remove('on'); };
  page.addEventListener('click', async e => {
    if (e.target.closest('[data-wo]')) {
      const c = dx.confidence(), F = FAULT_BY_ID[c.top.id], v = state.fleet?.vehicles.find(x => x.id === vehicle);
      await api.post('/api/workorders', { vehicle, name: v?.name || vehicle, fault: c.top.id, proc: F.proc, priority: 'P2 priority', source: 'AI diagnostics', confidence: c.top.p });
      toast({ title: 'Work order raised', body: `${esc(F.name)} · ${F.proc}`, level: 'ok' });
    }
    if (e.target.closest('[data-report]')) report();
  });

  function report() {
    const c = dx.confidence(), F = FAULT_BY_ID[c.top.id], post = dx.posterior();
    modal({ title: 'Diagnostic report', wide: true, body: `<div class="mono" style="font-size:12.5px">
      <div>DATE ${new Date().toISOString().slice(0, 16).replace('T', ' ')}Z · TECHNICIAN ${esc(state.me?.name || '—')} · VEHICLE ${esc(vehicle || 'walk-in')}</div><hr class="rule">
      <b>FINDING:</b> ${esc(F.name)} (${(c.top.p * 100).toFixed(1)}%) → corrective task ${F.proc} (${esc(COMPONENT_BY_ID[F.comp].name)})<br>
      <b>DIFFERENTIAL:</b> ${DX_FAULTS.map(f => [f, post[f]]).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([f, p]) => `${f} ${(p * 100).toFixed(1)}%`).join(' · ')}<br>
      <b>ML EVIDENCE:</b> ${dx.ml ? `fused at weight ${dx.mlWeight}` : 'not used'} · <b>TEST TIME:</b> ${dx.usedMinutes()} min · <b>ENTROPY:</b> ${entropy(post).toFixed(2)} bits<hr class="rule">
      <b>EVIDENCE</b><ol>${dx.trace.filter(t => t.value != null).map(t => `<li>${t.value ? 'POSITIVE' : 'NEGATIVE'} — ${esc((SYMPTOM_BY_ID[t.id] || TEST_BY_ID[t.id]).label || TEST_BY_ID[t.id].name)}${t.note ? ' (' + esc(t.note) + ')' : ''}</li>`).join('')}</ol></div>`,
      actions: [{ label: 'Print', cls: 'primary', icon: 'printer', run: () => { window.print(); return false; } }] });
  }

  const offVoice = registerVoice([
    { re: /^(yes|yeah|yep|affirmative|correct)$/, label: 'yes (answer question)', run: () => { const id = $('[data-q]', page).dataset.sym; if (id && !dx.evidence.has(id)) record(id, true, 'voice'); } },
    { re: /^(no|nope|negative)$/, label: 'no (answer question)', run: () => { const id = $('[data-q]', page).dataset.sym; if (id && !dx.evidence.has(id)) record(id, false, 'voice'); } },
    { re: /^(test |result )?positive$/, label: 'best test positive', run: () => { const t = dx.rankTests(sortBy)[0]; if (t) record(t.test.id, true, 'voice'); } },
    { re: /^(test |result )negative$/, label: 'best test negative', run: () => { const t = dx.rankTests(sortBy)[0]; if (t) record(t.test.id, false, 'voice'); } },
    { phrases: ['next test', 'what should i check', 'what next'], label: 'next test', run: () => { const t = dx.rankTests(sortBy)[0]; speak(t ? `Run the ${t.test.name}. It takes ${t.test.mins} minutes.` : 'No further tests.', { force: true }); } },
    { phrases: ['reset diagnosis', 'start over'], label: 'reset diagnosis', run: () => $('[data-reset]', page).click() },
  ]);

  if (query.symptoms) query.symptoms.split(',').filter(s => SYMPTOM_BY_ID[s]).forEach(s => dx.observe(s, true, 'copilot'));
  await loadVehicle();
  return () => offVoice();
}
