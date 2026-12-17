// §02 Fleet Readiness — live AI predictions, RUL bands, bay scheduler, work orders.
import { el, icon, esc, $, fmt, healthColor } from '../core/dom.js';
import { state, on } from '../core/state.js';
import { api } from '../core/net.js';
import { go } from '../core/router.js';
import { toast, modal } from '../core/ui.js';
import { gaugeSVG } from '../ui/charts.js';
import { VEHICLE_TYPES, FAULT_BY_ID, SIM } from '../../shared/catalog.js';
import { PROC_BY_ID } from '../../shared/procedures.js';

const BAYS = 3, HORIZON = 72;

export async function mount(page) {
  let view = innerWidth < 760 ? 'cards' : 'table';
  let wos = [];
  page.innerHTML = `
  <div class="row wrap" style="margin-bottom:14px">
    <div class="seg" data-view><button data-v="table">${icon('table-2', 'sm')}Table</button><button data-v="cards">${icon('layout-grid', 'sm')}Cards</button></div>
    <span class="sp"></span>
    <span class="fig-cap">Sim speed</span>
    <div class="seg" data-speed>${[0, 0.02, 1, 4, 16, 32].map(s => `<button data-s="${s}">${s === 0.02 ? 'Demo' : s ? s + '×' : icon('pause', 'sm')}</button>`).join('')}</div>
    <label class="row" style="gap:6px;font-size:13px"><input type="checkbox" data-rand> Random faults</label>
  </div>
  <div class="grid" style="grid-template-columns:220px repeat(3,minmax(0,1fr));" data-kpis></div>
  <div class="grid" style="grid-template-columns:minmax(0,2.2fr) minmax(0,1fr);margin-top:16px" data-main>
    <section class="plate"><div class="plate-h"><h3>${icon('truck', 'sm')}Vehicle status board</h3><span class="fig">FIG 3 · AI ASSESSMENT · 12-H WINDOW</span></div><div class="plate-b flush" data-board style="overflow:auto"></div></section>
    <section class="plate"><div class="plate-h"><h3>${icon('siren', 'sm')}Alert log</h3><span class="tools"><button class="btn sm ghost" data-clear>${icon('filter', 'sm')}<span data-flt>All</span></button></span></div><div class="plate-b feed" style="max-height:560px" data-feed></div></section>
  </div>
  <div class="grid g2" style="margin-top:16px">
    <section class="plate"><div class="plate-h"><h3>${icon('calendar-range', 'sm')}Maintenance bay schedule</h3><span class="fig">EDF · DEADLINE = RUL 5th pct.</span></div><div class="plate-b" data-gantt></div></section>
    <section class="plate"><div class="plate-h"><h3>${icon('clipboard-list', 'sm')}Work orders</h3><span class="tools"><button class="btn sm" data-auto>${icon('wand-sparkles', 'sm')}Auto-generate</button><button class="btn sm ghost icon" data-print title="Print">${icon('printer', 'sm')}</button></span></div><div class="plate-b" data-wos style="max-height:420px;overflow:auto"></div></section>
  </div>`;
  if (innerWidth < 1100) $('[data-main]', page).style.gridTemplateColumns = 'minmax(0,1fr)';
  if (innerWidth < 760) $('[data-kpis]', page).style.gridTemplateColumns = 'minmax(0,1fr) minmax(0,1fr)';

  const setSeg = () => {
    $('[data-view]', page).querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === view));
    $('[data-speed]', page).querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.s === state.fleet?.speed));
    $('[data-rand]', page).checked = !!state.fleet?.randomFaults;
  };
  $('[data-view]', page).onclick = e => { const b = e.target.closest('button'); if (b) { view = b.dataset.v; setSeg(); render(state.fleet); } };
  $('[data-speed]', page).onclick = async e => { const b = e.target.closest('button'); if (!b) return; await api.post('/api/sim', { speed: +b.dataset.s }); };
  $('[data-rand]', page).onchange = e => api.post('/api/sim', { randomFaults: e.target.checked });

  // ---- KPIs ----
  function kpis(f) {
    const wo = wos.filter(w => w.status !== 'done').length;
    const meanHi = f.vehicles.reduce((a, v) => a + v.hi, 0) / f.vehicles.length;
    const pred = f.vehicles.filter(v => v.faulty);
    $('[data-kpis]', page).innerHTML = `
      <div class="plate" style="display:grid;place-items:center;padding:8px 0 4px">${gaugeSVG(f.readiness, { size: 170, label: 'READINESS %', sub: `${f.counts.FMC} FMC · ${f.counts.PMC} PMC · ${f.counts.NMC} NMC` })}</div>
      <div class="plate kpi"><span class="lab">${icon('heart-pulse', 'sm')}Mean health index</span><span class="val">${Math.round(meanHi * 100)}<small>%</small></span><span class="sub">min over 9 components per vehicle</span></div>
      <div class="plate kpi"><span class="lab">${icon('brain', 'sm')}Developing faults</span><span class="val">${pred.length}</span><span class="sub">${pred.map(v => `${v.id}:${v.top}`).join(' · ') || 'none predicted'}</span></div>
      <div class="plate kpi"><span class="lab">${icon('clipboard-list', 'sm')}Open work orders</span><span class="val">${wo}</span><span class="sub">sim +${f.simHours.toFixed(0)} h · ${f.speed}× speed</span></div>`;
  }

  // ---- board ----
  const rulBar = r => {
    if (!r) return '<span class="dim mono" style="font-size:11px">—</span>';
    const k = v => Math.max(0, Math.min(100, (v / SIM.RUL_CAP) * 100));
    return `<div style="display:grid;gap:3px"><div class="rulbar" title="RUL ${Math.round(r.mean)} h · 90% band ${Math.round(r.lo)}–${Math.round(r.hi)} h"><div class="ticks"></div><div class="band" style="left:${k(r.lo)}%;width:${k(r.hi) - k(r.lo)}%"></div><div class="mean" style="left:${k(r.mean)}%"></div></div><span class="mono" style="font-size:10.5px">${fmt.h(r.mean)} <span class="dim">[${Math.round(r.lo)}–${Math.round(r.hi)}]</span></span></div>`;
  };
  const pred = v => v.failed ? `<span class="tag nmc">${icon('octagon-x', 'sm')}${esc(FAULT_BY_ID[v.failed].name)}</span>` : v.faulty ? `<b>${esc(FAULT_BY_ID[v.top].name)}</b><div class="mono dim" style="font-size:10.5px">p = ${(v.topProb * 100).toFixed(0)}% · ${FAULT_BY_ID[v.top].proc}</div>` : v.anomaly?.alarm ? '<span class="tag caution">Anomaly · unclassified</span>' : '<span class="dim">Nominal</span>';
  function board(f) {
    const vs = [...f.vehicles].sort((a, b) => ({ NMC: 0, PMC: 1, FMC: 2 }[a.status] - { NMC: 0, PMC: 1, FMC: 2 }[b.status]) || a.hi - b.hi);
    const b = $('[data-board]', page);
    if (view === 'table') {
      b.innerHTML = `<table class="tbl"><thead><tr><th>Vehicle</th><th>Status</th><th style="width:130px">Health</th><th>AI prediction</th><th style="width:150px">Remaining life</th><th class="num">Anomaly</th><th class="num">Eng. h</th><th></th></tr></thead><tbody>${vs.map(v => `
        <tr class="click" data-id="${v.id}">
          <td><div class="vname">${esc(v.name)}</div><div class="vsub">${v.hull} · ${VEHICLE_TYPES[v.type].name} · ${v.climate}</div></td>
          <td><span class="tag ${v.status.toLowerCase()}"><span class="dot ${v.status}"></span>${v.status}</span></td>
          <td><div class="meter"><i style="width:${v.hi * 100}%;background:${healthColor(v.hi)}"></i></div><span class="mono" style="font-size:11px">${Math.round(v.hi * 100)}%</span></td>
          <td>${pred(v)}</td><td>${rulBar(v.rul)}</td>
          <td class="num" style="color:${v.anomaly?.alarm ? 'var(--red)' : 'inherit'}">${v.anomaly ? v.anomaly.score.toFixed(2) : '—'}</td>
          <td class="num">${v.hours}</td>
          <td class="nowrap"><button class="btn icon sm ghost" data-act="twin" title="Digital twin">${icon('box', 'sm')}</button><button class="btn icon sm ghost" data-act="dx" title="Diagnose">${icon('stethoscope', 'sm')}</button><button class="btn icon sm ghost" data-act="wo" title="Create work order" ${v.faulty || v.failed ? '' : 'disabled'}>${icon('clipboard-plus', 'sm')}</button></td>
        </tr>`).join('')}</tbody></table>`;
    } else {
      b.innerHTML = vs.map(v => `<div class="vcard" data-id="${v.id}"><span class="dot ${v.status}" style="margin-top:6px"></span><div><div class="vname">${esc(v.name)} <span class="tag ${v.status.toLowerCase()}" style="margin-left:6px">${v.status}</span></div><div class="vsub">${v.hull} · ${VEHICLE_TYPES[v.type].name}</div><div style="margin-top:6px">${pred(v)}</div></div><div style="width:150px">${rulBar(v.rul)}<div class="meter" style="margin-top:6px"><i style="width:${v.hi * 100}%;background:${healthColor(v.hi)}"></i></div></div></div>`).join('');
    }
  }
  $('[data-board]', page).onclick = e => {
    const row = e.target.closest('[data-id]'); if (!row) return;
    const id = row.dataset.id, act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'dx') return go('diagnose?vehicle=' + id);
    if (act === 'wo') return createWO(state.fleet.vehicles.find(v => v.id === id));
    go('twin/' + id);
  };

  // ---- alerts ----
  let filter = 'all';
  function feed() {
    const list = state.alerts.filter(a => filter === 'all' || a.level !== 'info');
    $('[data-feed]', page).innerHTML = list.slice(0, 80).map(a => `<div class="feed-item" data-v="${a.vehicle}"><span class="lv ${a.level}"></span><div><b class="cond up" style="letter-spacing:.06em">${esc(a.name)}</b> <span class="tag ${a.level === 'info' ? '' : a.level}" style="height:18px;font-size:10.5px">${a.level}</span><div style="font-size:13px">${esc(a.text)}</div></div><span class="t">+${a.simHours.toFixed(0)}h</span></div>`).join('') || '<div class="empty">No alerts</div>';
  }
  $('[data-clear]', page).onclick = () => { filter = filter === 'all' ? 'action' : 'all'; $('[data-flt]', page).textContent = filter === 'all' ? 'All' : 'Actionable'; feed(); };
  $('[data-feed]', page).onclick = e => { const i = e.target.closest('[data-v]'); if (i) go('twin/' + i.dataset.v); };

  // ---- scheduler (earliest-deadline-first over 3 bays) ----
  function schedule(f) {
    const jobs = f.vehicles.filter(v => v.faulty || v.failed).map(v => {
      const fault = v.failed || v.top, proc = PROC_BY_ID[FAULT_BY_ID[fault].proc];
      const dur = Math.max(2, Math.round((proc.mins / 60) * 3 + 1.5));     // task + access/test overhead
      const dl = v.failed ? 0 : Math.max(0, v.rul ? v.rul.lo : 200);
      return { v, fault, proc, dur, dl };
    }).sort((a, b) => a.dl - b.dl);
    const free = Array(BAYS).fill(0), out = [];
    for (const j of jobs) {
      const b = free.indexOf(Math.min(...free));
      j.bay = b; j.start = free[b]; j.end = j.start + j.dur; free[b] = j.end;
      j.late = j.end > j.dl && j.dl < HORIZON; j.urgent = j.dl < 24;
      out.push(j);
    }
    const pct = h => Math.min(100, (h / HORIZON) * 100);
    $('[data-gantt]', page).innerHTML = `<div class="gantt">${Array.from({ length: BAYS }, (_, b) => `<div class="gantt-row"><span class="bay">BAY ${b + 1}</span><div class="lane">${out.filter(j => j.bay === b && j.start < HORIZON).map(j => `<div class="job ${j.late ? 'late' : j.urgent ? 'urgent' : ''}" data-id="${j.v.id}" style="left:${pct(j.start)}%;width:calc(${pct(j.end) - pct(j.start)}% - 2px)" title="${esc(j.v.name)} · ${esc(FAULT_BY_ID[j.fault].name)} · ${j.dur} h · deadline ${Math.round(j.dl)} h">${esc(j.v.id)} · ${j.fault}</div>`).join('')}</div></div>`).join('')}
      <div class="gantt-axis"><span></span><div class="ax">${[0, 12, 24, 36, 48, 60, 72].map(h => `<span>+${h}h</span>`).join('')}</div></div></div>
      <div class="legend-inline" style="margin-top:10px"><span><i style="background:var(--olive)"></i>Scheduled</span><span><i style="background:var(--signal)"></i>Deadline &lt; 24 h</span><span><i style="background:var(--red)"></i>Misses deadline — escalate</span></div>
      <p class="dim" style="font-size:12.5px;margin:8px 0 0">${out.length ? `${out.length} jobs · ${out.filter(j => j.late).length} at risk. Deadline is the RUL lower bound (5th percentile), so jobs finish before failure with ≥95% confidence.` : 'No predicted faults — bays free for scheduled services.'}</p>`;
  }
  $('[data-gantt]', page).onclick = e => { const j = e.target.closest('[data-id]'); if (j) go('twin/' + j.dataset.id); };

  // ---- work orders ----
  async function loadWOs() { wos = await api.get('/api/workorders'); renderWOs(); if (state.fleet) kpis(state.fleet); }
  function renderWOs() {
    $('[data-wos]', page).innerHTML = wos.map(w => `<div class="wo"><span class="id">${w.id}</span><div><b>${esc(w.name || w.vehicle)}</b> — ${esc(FAULT_BY_ID[w.fault]?.name || w.fault || 'Investigation')}<div class="mono dim" style="font-size:10.5px">${w.proc || esc(w.source || '—')} · ${w.priority || ''} · created ${fmt.ago(w.created)}${w.assignee ? ' · ' + esc(w.assignee) : ''}</div></div>
      <div class="row" style="gap:4px"><span class="tag ${w.status === 'done' ? 'ok' : w.status === 'in_progress' ? 'caution' : ''}">${w.status.replace('_', ' ')}</span>${w.status !== 'done' ? `<button class="btn sm" data-st="${w.status === 'open' ? 'in_progress' : 'done'}" data-id="${w.id}">${w.status === 'open' ? 'Start' : 'Close'}</button>` : ''}${w.proc ? `<button class="btn sm ghost icon" data-proc="${w.proc}" title="Open procedure">${icon('list-checks', 'sm')}</button>` : ''}</div></div>`).join('') || '<div class="empty">No work orders. Use “Create work order” on a vehicle, or auto-generate from AI predictions.</div>';
  }
  $('[data-wos]', page).onclick = async e => {
    const s = e.target.closest('[data-st]');
    if (s) { await api.patch('/api/workorders/' + s.dataset.id, { status: s.dataset.st, assignee: state.me?.name }); if (s.dataset.st === 'done') toast({ title: 'Work order closed', body: 'Vehicle returned to service; AI will re-assess.', level: 'ok' }); loadWOs(); }
    const p = e.target.closest('[data-proc]'); if (p) go('procedure/' + p.dataset.proc);
  };
  async function createWO(v, quiet = false) {
    if (!v) return;
    const fault = v.failed || v.top;
    if (wos.some(w => w.vehicle === v.id && w.fault === fault && w.status !== 'done')) { if (!quiet) toast({ title: 'Work order already open', level: 'caution' }); return; }
    await api.post('/api/workorders', { vehicle: v.id, name: v.name, fault, proc: FAULT_BY_ID[fault].proc, priority: v.status === 'NMC' ? 'P1 urgent' : 'P2 priority', due: v.rul ? Math.round(v.rul.lo) : 0, source: 'AI prediction' });
    if (!quiet) toast({ title: `Work order created · ${v.name}`, body: esc(FAULT_BY_ID[fault].name), level: 'ok' });
  }
  $('[data-auto]', page).onclick = async () => { const list = state.fleet.vehicles.filter(v => v.faulty || v.failed); for (const v of list) await createWO(v, true); toast({ title: `${list.length} vehicles checked`, body: 'Work orders raised for every AI-predicted fault.', level: 'ok' }); loadWOs(); };
  $('[data-print]', page).onclick = () => {
    const open = wos.filter(w => w.status !== 'done');
    const m = modal({ title: 'Work order sheet', wide: true, body: `<div class="mono" style="font-size:12px">${open.map(w => { const p = PROC_BY_ID[w.proc]; return `<div style="border:1px solid var(--rule);padding:10px;margin-bottom:10px"><b>${w.id}</b> · ${esc(w.name)} · ${esc(FAULT_BY_ID[w.fault]?.name || 'Investigation')} · ${esc(w.priority || '')}<br>${p ? `Task ${p.id}: ${esc(p.title)} (${p.mins} min) · tools: ${esc(p.tools.join(', '))}<ol>${p.steps.map(s => `<li>${esc(s.t)}${s.spec ? ' [' + esc(s.spec) + ']' : ''}</li>`).join('')}</ol>` : `Source: ${esc(w.source || '—')} ${esc(w.note || '')}<br><br>`}Technician: ____________ Sign-off: ____________</div>`; }).join('') || 'No open work orders.'}</div>`, actions: [{ label: 'Print', cls: 'primary', icon: 'printer', run: () => { window.print(); return false; } }] });
    m.root.classList.add('print-modal');
  };

  function render(f) { if (!f) return; setSeg(); kpis(f); board(f); schedule(f); }
  render(state.fleet); feed(); loadWOs();
  const off1 = on('fleet', render), off2 = on('alerts', feed), off3 = on('workorder', loadWOs);
  return () => { off1(); off2(); off3(); };
}
