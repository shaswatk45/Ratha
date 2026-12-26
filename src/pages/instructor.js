// §10 Instructor Console — run the exercise: devices & casting, fault injection, ground truth vs AI,
// live trainee progress, results export and the field defect log.
import { icon, esc, $, $$, fmt } from '../core/dom.js';
import { state, on } from '../core/state.js';
import { api, send, subscribe } from '../core/net.js';
import { toast, modal, confirmBox } from '../core/ui.js';
import { FLEET, FAULTS, FAULT_BY_ID, COMPONENTS, COMPONENT_BY_ID, VEHICLE_TYPES } from '../../shared/catalog.js';
import { PROCEDURES, PROC_BY_ID } from '../../shared/procedures.js';

export async function mount(page) {
  const progress = new Map();   // trainee id → last progress
  let results = [], defects = [], truth = {};

  page.innerHTML = `
  <div class="grid g3" style="gap:16px">
    <section class="plate"><div class="plate-h"><h3>${icon('radio-tower', 'sm')}Connected devices</h3><span class="fig" data-devn></span></div><div class="plate-b flush" data-devs style="max-height:320px;overflow:auto"></div></section>
    <section class="plate"><div class="plate-h"><h3>${icon('cast', 'sm')}Cast to AR</h3><span class="fig">LAPTOP → PHONE</span></div><div class="plate-b col" style="gap:8px">
      <select class="input" data-cveh><option value="">Training model (no vehicle)</option>${FLEET.map(v => `<option value="${v.id}">${esc(v.name)} · ${VEHICLE_TYPES[v.type].name}</option>`).join('')}</select>
      <select class="input" data-ccomp><option value="">— component —</option>${COMPONENTS.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select>
      <select class="input" data-cproc><option value="">— or a procedure —</option>${PROCEDURES.map(p => `<option value="${p.id}">${p.id} · ${esc(p.title)}</option>`).join('')}</select>
      <select class="input" data-cto><option value="">All phones in AR</option></select>
      <button class="btn accent" data-cast>${icon('send', 'sm')}Cast</button>
    </div></section>
    <section class="plate"><div class="plate-h"><h3>${icon('megaphone', 'sm')}Broadcast</h3></div><div class="plate-b col" style="gap:8px">
      <textarea class="input" rows="3" data-msg placeholder="e.g. All teams: MULE-07 reports overheating. Begin diagnostics."></textarea>
      <div class="row" style="gap:6px"><div class="seg" data-lvl><button data-l="info" class="on">Info</button><button data-l="caution">Caution</button><button data-l="warning">Warning</button></div><span class="sp"></span><button class="btn primary" data-send>${icon('send', 'sm')}Send</button></div>
      <hr class="rule"><div class="fig-cap">Simulation</div>
      <div class="row wrap" style="gap:6px"><div class="seg" data-speed>${[0, 0.02, 1, 4, 16, 32].map(s => `<button data-s="${s}">${s === 0.02 ? 'Demo' : s ? s + '×' : 'Pause'}</button>`).join('')}</div><label class="row" style="gap:6px;font-size:13px"><input type="checkbox" data-rand> Random faults</label></div>
    </div></section>
  </div>

  <div class="shead" style="margin-top:22px"><span class="n">§10.2</span><h2>Scenario control · ground truth vs AI</h2><span class="rule"></span><span class="mono dim" style="font-size:12px" data-agree></span></div>
  <div class="grid" style="grid-template-columns:minmax(0,1fr) 340px;gap:16px" data-g1>
    <section class="plate"><div class="plate-b flush" style="overflow:auto"><table class="tbl" data-truth></table></div></section>
    <section class="plate"><div class="plate-h"><h3>${icon('syringe', 'sm')}Inject fault</h3><span class="fig">INSTRUCTOR ONLY</span></div><div class="plate-b col" style="gap:8px">
      <select class="input" data-iveh>${FLEET.map(v => `<option value="${v.id}">${esc(v.name)}</option>`).join('')}</select>
      <select class="input" data-ifault>${FAULTS.filter(f => f.id !== 'NOM').map(f => `<option value="${f.id}">${esc(f.name)}</option>`).join('')}</select>
      <div class="slider-row"><span>Initial damage</span><input type="range" min="0.05" max="0.9" step="0.05" value="0.35" data-id><output class="mono">35%</output></div>
      <div class="slider-row"><span>Growth rate</span><input type="range" min="0.001" max="0.02" step="0.001" value="0.0035" data-ir><output class="mono">0.0035/h</output></div>
      <div class="row" style="gap:6px"><button class="btn accent" data-inject>${icon('zap', 'sm')}Inject</button><button class="btn" data-repair>${icon('wrench', 'sm')}Repair all</button></div>
      <p class="mono dim" style="font-size:11px;margin:0">Trainees see only sensor data and the AI's view — never the injected truth.</p>
    </div></section>
  </div>

  <div class="grid g2" style="margin-top:16px;gap:16px">
    <section class="plate"><div class="plate-h"><h3>${icon('users', 'sm')}Live trainee progress</h3><span class="fig">WEBSOCKET</span></div><div class="plate-b col" data-prog style="gap:8px;max-height:360px;overflow:auto"></div></section>
    <section class="plate"><div class="plate-h"><h3>${icon('table', 'sm')}Results</h3><span class="tools"><button class="btn sm" data-csv>${icon('download', 'sm')}CSV</button></span></div><div class="plate-b flush" data-res style="max-height:360px;overflow:auto"></div></section>
  </div>
  <section class="plate" style="margin-top:16px"><div class="plate-h"><h3>${icon('camera', 'sm')}Field defect log</h3><span class="fig">FROM AR INSPECTION CAMERA</span></div><div class="plate-b"><div class="defects" data-defects></div></div></section>`;
  if (innerWidth < 1100) $('[data-g1]', page).style.gridTemplateColumns = 'minmax(0,1fr)';

  // ---------- devices ----------
  function renderDevices() {
    const list = state.presence || [];
    $('[data-devn]', page).textContent = `${list.length} ONLINE`;
    $('[data-devs]', page).innerHTML = list.map(p => `<div class="dev-row"><span class="dot" style="background:var(--ok)"></span>${icon(p.device === 'phone' ? 'smartphone' : 'monitor', 'sm')}<div class="grow"><b>${esc(p.name)}</b>${p.id === state.myId ? ' <span class="tag">you</span>' : ''}<div class="mono dim" style="font-size:11px">${esc(p.role)} · #/${esc(p.page || '')} · ${fmt.ago(p.since)}</div></div>${p.id !== state.myId ? `<button class="btn sm ghost icon" data-ping="${p.id}" title="Cast selection to this device">${icon('cast', 'sm')}</button>` : ''}</div>`).join('') || '<div class="empty">No devices.</div>';
    const sel = $('[data-cto]', page), cur = sel.value;
    sel.innerHTML = `<option value="">All phones in AR</option>${list.filter(p => p.id !== state.myId).map(p => `<option value="${p.id}">${esc(p.name)} (${p.device})</option>`).join('')}`;
    sel.value = cur;
  }
  function cast(to) {
    const vehicle = $('[data-cveh]', page).value || null, comp = $('[data-ccomp]', page).value || null, proc = $('[data-cproc]', page).value || null;
    const label = proc ? `${proc} · ${PROC_BY_ID[proc].title}` : comp ? COMPONENT_BY_ID[comp].name : vehicle ? FLEET.find(v => v.id === vehicle).name : 'Training model';
    send({ type: 'cast', to: to || undefined, payload: { vehicle, comp, proc, step: 0, label, auto: true } });
    toast({ title: 'Cast sent', body: esc(label), level: 'signal', timeout: 2500 });
  }
  $('[data-cast]', page).onclick = () => cast($('[data-cto]', page).value);
  page.addEventListener('click', e => { const b = e.target.closest('[data-ping]'); if (b) cast(b.dataset.ping); });

  // ---------- broadcast & sim ----------
  let lvl = 'info';
  $('[data-lvl]', page).onclick = e => { const b = e.target.closest('button'); if (!b) return; lvl = b.dataset.l; $$('[data-lvl] button', page).forEach(x => x.classList.toggle('on', x === b)); };
  $('[data-send]', page).onclick = () => { const t = $('[data-msg]', page).value.trim(); if (!t) return; send({ type: 'message', text: t, level: lvl }); $('[data-msg]', page).value = ''; };
  $('[data-speed]', page).onclick = async e => { const b = e.target.closest('button'); if (b) await api.post('/api/sim', { speed: +b.dataset.s }); };
  $('[data-rand]', page).onchange = e => api.post('/api/sim', { randomFaults: e.target.checked });
  function renderSim() { const f = state.fleet; if (!f) return; $$('[data-speed] button', page).forEach(b => b.classList.toggle('on', +b.dataset.s === f.speed)); $('[data-rand]', page).checked = !!f.randomFaults; }

  // ---------- inject / truth ----------
  $('[data-id]', page).oninput = e => (e.target.nextElementSibling.textContent = `${Math.round(e.target.value * 100)}%`);
  $('[data-ir]', page).oninput = e => (e.target.nextElementSibling.textContent = `${(+e.target.value).toFixed(4)}/h`);
  $('[data-inject]', page).onclick = async () => {
    const id = $('[data-iveh]', page).value, fault = $('[data-ifault]', page).value;
    const r = await api.post(`/api/vehicles/${id}/inject`, { fault, d: +$('[data-id]', page).value, rate: +$('[data-ir]', page).value });
    toast({ title: r.ok ? 'Fault injected' : 'Injection failed', body: `${esc(FLEET.find(v => v.id === id).name)} · ${esc(FAULT_BY_ID[fault].name)}`, level: r.ok ? 'caution' : 'warning' });
    loadTruth();
  };
  $('[data-repair]', page).onclick = async () => {
    const id = $('[data-iveh]', page).value;
    if (!(await confirmBox('Repair all faults?', `Reset every degradation on ${esc(FLEET.find(v => v.id === id).name)} and close its work orders.`))) return;
    await api.post(`/api/vehicles/${id}/repair`, {}); loadTruth();
  };
  let truthBusy = false;
  async function loadTruth() {
    if (truthBusy) return; truthBusy = true;
    try { const rows = await Promise.all(FLEET.map(v => api.get(`/api/vehicles/${v.id}?n=2&truth=1`).catch(() => null))); rows.forEach(r => r && (truth[r.id] = r)); } finally { truthBusy = false; }
    renderTruth();
  }
  function renderTruth() {
    let agree = 0, n = 0;
    const rows = FLEET.map(v => {
      const d = truth[v.id]; if (!d) return '';
      const dmg = Object.entries(d.truth?.damage || {}).filter(([, x]) => x > 0.02).sort((a, b) => b[1] - a[1]);
      const tTop = dmg[0] && dmg[0][1] > 0.15 ? dmg[0][0] : 'NOM', aTop = d.top;
      const ok = tTop === aTop; n++; if (ok) agree++;
      return `<tr><td><b>${esc(v.name)}</b><div class="mono dim" style="font-size:11px">${VEHICLE_TYPES[v.type].name}</div></td><td><span class="tag ${d.status.toLowerCase()}">${d.status}</span></td>
        <td>${dmg.length ? dmg.slice(0, 3).map(([f, x]) => `<div class="row" style="gap:6px"><span class="mono" style="width:52px">${f}</span><div class="meter" style="flex:1;max-width:120px"><i style="width:${x * 100}%;background:${x > 0.6 ? 'var(--red)' : x > 0.3 ? 'var(--amber)' : 'var(--s2)'}"></i></div><span class="mono" style="font-size:11px">${Math.round(x * 100)}%</span></div>`).join('') : '<span class="dim">healthy</span>'}</td>
        <td><b>${aTop === 'NOM' ? '<span class="dim">Nominal</span>' : esc(FAULT_BY_ID[aTop].name)}</b><div class="mono dim" style="font-size:11px">${Math.round(d.topProb * 100)}% · anomaly ${d.anomaly.score.toFixed(1)}</div></td>
        <td class="num mono">${d.rul ? Math.round(d.rul.mean) + ' h' : '—'}</td><td>${ok ? `<span class="tag ok">${icon('check', 'sm')}match</span>` : tTop !== 'NOM' && aTop === 'NOM' ? '<span class="tag caution">not yet seen</span>' : '<span class="tag warning">mismatch</span>'}</td></tr>`;
    }).join('');
    $('[data-truth]', page).innerHTML = `<thead><tr><th>Vehicle</th><th>Status</th><th>Ground truth (simulator damage)</th><th>AI top diagnosis</th><th class="num">RUL</th><th>Agreement</th></tr></thead><tbody>${rows}</tbody>`;
    $('[data-agree]', page).textContent = n ? `AI agrees with ground truth on ${agree}/${n} vehicles` : '';
  }

  // ---------- progress ----------
  function renderProg() {
    const items = [...progress.values()].sort((a, b) => b.at - a.at);
    $('[data-prog]', page).innerHTML = items.map(p => `<div class="prog-item"><div class="row" style="justify-content:space-between"><b>${esc(p.name)}</b><span class="mono dim" style="font-size:11px">${fmt.ago(p.at)}</span></div>
      <div class="mono" style="font-size:12px">${esc(p.proc)} · ${esc(p.mode)} · step ${p.step}/${p.total}${p.errors ? ` · <span style="color:var(--red)">${p.errors} errors</span>` : ''}${p.done ? ` · <b>${p.score != null ? Math.round(p.score * 100) + '%' : 'done'}</b>` : ''}</div>
      <div class="meter ticks"><i style="width:${(p.step / p.total) * 100}%;background:${p.done ? 'var(--ok)' : 'var(--olive)'}"></i></div></div>`).join('') || '<div class="empty">Trainee activity in Procedures appears here live.</div>';
  }
  const offP = on('progress', m => { progress.set(m.from, { ...m, at: Date.now() }); renderProg(); });

  // ---------- results ----------
  async function loadResults() { try { results = await api.get('/api/results'); } catch { results = []; } renderResults(); }
  function renderResults() {
    $('[data-res]', page).innerHTML = `<table class="tbl"><thead><tr><th>When</th><th>Who</th><th>Activity</th><th class="num">Score</th><th class="num">Time</th></tr></thead><tbody>${results.slice(0, 80).map(r => `<tr><td class="mono" style="font-size:11.5px">${fmt.ago(r.ts)}</td><td>${esc(r.name || '—')}</td><td>${esc(r.kind === 'challenge' ? `Drill · ${r.level} · ${r.correct ? '✓' : '✗'} ${r.truth}` : r.kind === 'vr-drill' ? `VR drill · ${r.correct ? '✓' : '✗'} ${r.truth}` : `${r.proc} · ${r.mode}`)}</td><td class="num">${r.score != null ? Math.round(r.score * 100) + '%' : '—'}</td><td class="num">${r.seconds ? Math.round(r.seconds / 60) + ' m' : '—'}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">No results yet.</td></tr>'}</tbody></table>`;
  }
  $('[data-csv]', page).onclick = () => {
    const cols = ['ts', 'name', 'role', 'kind', 'proc', 'mode', 'level', 'truth', 'declared', 'correct', 'score', 'points', 'errors', 'seconds'];
    const csv = [cols.join(','), ...results.map(r => cols.map(c => { const v = c === 'ts' ? new Date(r.ts).toISOString() : r[c] ?? ''; return /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v; }).join(','))].join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `ratha-results-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  };
  const offR = on('result', m => { results.unshift(m.result); renderResults(); });

  // ---------- defects ----------
  async function loadDefects() { try { defects = await api.get('/api/defects'); } catch { defects = []; } renderDefects(); }
  function renderDefects() {
    $('[data-defects]', page).innerHTML = defects.map((d, i) => `<figure class="defect" data-di="${i}">${d.file ? `<img src="${d.file}" alt="defect ${esc(d.id)}" loading="lazy">` : `<div class="empty" style="aspect-ratio:4/3">no image</div>`}
      <figcaption><b class="mono">${esc(d.id)}</b> · ${fmt.ago(d.ts)}<br>${esc(d.vehicle ? FLEET.find(v => v.id === d.vehicle)?.name || d.vehicle : 'unassigned')}${d.comp ? ' · ' + esc(COMPONENT_BY_ID[d.comp]?.name || d.comp) : ''}<br>${(d.findings || []).map(f => `<span class="tag ${f.severity === 'severe' ? 'warning' : 'caution'}">${esc(f.cls)} ${esc(f.severity)}</span>`).join(' ')}</figcaption></figure>`).join('') || '<div class="empty">Captures from AR Field Mode → Inspection camera appear here.</div>';
  }
  $('[data-defects]', page).onclick = e => {
    const f = e.target.closest('[data-di]'); if (!f) return; const d = defects[+f.dataset.di];
    modal({ title: `Defect ${d.id}`, wide: true, body: `${d.file ? `<img src="${d.file}" style="width:100%;display:block;margin-bottom:10px">` : ''}<dl class="kv"><dt>Logged</dt><dd>${new Date(d.ts).toLocaleString()} by ${esc(d.by || '—')}</dd><dt>Vehicle</dt><dd>${esc(d.vehicle || '—')}</dd><dt>Location</dt><dd>${esc(d.comp ? COMPONENT_BY_ID[d.comp]?.name : '—')}</dd><dt>Findings</dt><dd>${(d.findings || []).map(x => `${esc(x.name)} — ${esc(x.severity)} (${(x.area * 100).toFixed(1)}%)`).join('<br>') || 'none'}</dd><dt>Note</dt><dd>${esc(d.note || '—')}</dd></dl>`,
      actions: d.vehicle ? [{ label: 'Raise work order', cls: 'accent', icon: 'clipboard-plus', run: async () => { await api.post('/api/workorders', { vehicle: d.vehicle, name: FLEET.find(v => v.id === d.vehicle)?.name, fault: null, proc: null, priority: 'P3 routine', source: `Defect ${d.id}`, note: d.note }); toast({ title: 'Work order raised', level: 'ok' }); } }] : [] });
  };
  const offD = on('defect', m => { defects.unshift(m.defect); renderDefects(); toast({ title: `New defect ${m.defect.id}`, body: 'Captured from an AR inspection camera.', level: 'caution' }); });

  const offPres = on('presence', renderDevices);
  const offF = on('fleet', renderSim);
  subscribe('progress', true);
  renderDevices(); renderSim(); renderProg();
  Promise.all([loadTruth(), loadResults(), loadDefects()]);   // not awaited: the router gets the clean-up below at once
  const ti = setInterval(loadTruth, 6000);
  return () => { clearInterval(ti); subscribe('progress', false); offP(); offR(); offD(); offPres(); offF(); };
}
