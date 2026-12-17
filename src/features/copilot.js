// RATHA — Maintenance Copilot: retrieval-augmented Q&A over the technical manual.
// Retrieval (BM25) and a grounded local answer composer run in the browser; when the
// server has Claude credentials the retrieved passages are sent to /api/copilot instead.
import { el, icon, esc, $ } from '../core/dom.js';
import { state } from '../core/state.js';
import { api } from '../core/net.js';
import { go } from '../core/router.js';
import { modal } from '../core/ui.js';
import { speak, dictate, voiceSupported } from '../core/voice.js';
import { PASSAGES, search } from './manual.js';
import { PROC_BY_ID, ACT_VERB } from '../../shared/procedures.js';
import { FAULT_BY_ID, SENSORS, COMPONENT_BY_ID } from '../../shared/catalog.js';
import { Diagnoser, parseSymptoms } from '../../shared/diagnosis.js';
import { TESTS } from '../../shared/knowledge.js';

let drawer = null, log = null, input = null, busy = false;
const history = [];

const SUGGEST = [
  'How do I replace the air filter?',
  'Engine is overheating and losing power',
  'What is the oil pressure limit?',
  'Which vehicles are not mission capable?',
  'How does the AI predict remaining life?',
  'How do I bleed the hydraulic accumulator?',
];

function ensure() {
  if (drawer) return;
  drawer = document.body.appendChild(el(`<aside class="drawer" aria-label="Maintenance copilot">
    <div class="cp-h">${icon('bot', 'lg')}<div class="grow"><h3>Maintenance Copilot</h3><div class="mono" style="font-size:10.5px;color:#A6A488" data-mode>Local retrieval · ${PASSAGES.length} manual passages</div></div>
      <button class="btn icon sm" data-x aria-label="Close">${icon('x', 'sm')}</button></div>
    <div class="cp-log" data-log></div>
    <div class="cp-sugg" data-sugg>${SUGGEST.map(s => `<span class="chip" data-s>${esc(s)}</span>`).join('')}</div>
    <form class="cp-in" data-f>
      ${voiceSupported ? `<button type="button" class="btn icon" data-mic title="Dictate">${icon('mic')}</button>` : ''}
      <input class="input" data-q placeholder="Ask the manual…" autocomplete="off">
      <button class="btn accent icon" title="Ask">${icon('send')}</button>
    </form></aside>`));
  log = $('[data-log]', drawer); input = $('[data-q]', drawer);
  $('[data-x]', drawer).onclick = close;
  $('[data-f]', drawer).onsubmit = e => { e.preventDefault(); ask(input.value); };
  $('[data-sugg]', drawer).onclick = e => { const c = e.target.closest('[data-s]'); if (c) ask(c.textContent); };
  const mic = $('[data-mic]', drawer);
  if (mic) mic.onclick = async () => {
    mic.classList.add('on');
    try { const t = await dictate({ onInterim: s => (input.value = s) }); if (t) ask(t); }
    catch { /* denied */ } finally { mic.classList.remove('on'); }
  };
  log.addEventListener('click', e => {
    const a = e.target.closest('[data-src]');
    if (a) { const p = PASSAGES[+a.dataset.src]; return showPassage(p); }
    const g = e.target.closest('[data-go]');
    if (g) { go(g.dataset.go); close(); }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && drawer.classList.contains('open')) close(); });
  addMsg('ai', `<p style="margin:0">Ask about any procedure, symptom, sensor limit or vehicle in the fleet. Answers are grounded in the technical manual and cite their sources.</p>`);
}

function showPassage(p) {
  const acts = [];
  if (p.proc) acts.push({ label: 'Open procedure', cls: 'primary', icon: 'list-checks', run: () => { go(`procedure/${p.proc}${p.step != null ? '?step=' + p.step : ''}`); close(); } });
  modal({ title: p.ref, body: `<div class="fig-cap">${esc(p.kind)}</div><h4 class="cond up" style="margin:4px 0 8px;font-size:18px">${esc(p.title)}</h4><p style="margin:0">${esc(p.text)}</p>`, actions: acts });
}

export function open(q) {
  ensure();
  drawer.classList.add('open');
  const m = $('[data-mode]', drawer);
  if (state.info?.copilotLLM) m.textContent = `Retrieval + Claude · ${PASSAGES.length} manual passages`;
  setTimeout(() => input.focus(), 250);
  if (q) ask(q);
}
export function close() { drawer?.classList.remove('open'); }

function addMsg(who, html) {
  const m = el(`<div class="cp-msg ${who}">${html}</div>`);
  log.appendChild(m);
  log.scrollTop = log.scrollHeight;
  return m;
}
const cites = hits => `<div class="cp-src">${hits.map((h, k) => `<a data-src="${h.i}" title="${esc(h.p.title)}">[${k + 1}] ${esc(h.p.ref)}</a>`).join('')}</div>`;

// ---------- local grounded answer composer ----------
function localAnswer(q, hits) {
  const ql = q.toLowerCase();
  // fleet questions
  const fleet = state.fleet?.vehicles || [];
  const veh = fleet.find(v => ql.replace(/[\s-]/g, '').includes(v.name.toLowerCase().replace(/-/g, '')) || new RegExp(`\\b${v.id.toLowerCase()}\\b`).test(ql));
  if (veh) {
    const f = veh.faulty ? FAULT_BY_ID[veh.top] : null;
    return { html: `<p style="margin:0"><b>${esc(veh.name)}</b> is <span class="tag ${veh.status.toLowerCase()}">${veh.status}</span> with health index ${(veh.hi * 100).toFixed(0)}%.
      ${f ? `The AI predicts <b>${esc(f.name)}</b> (${Math.round(veh.topProb * 100)}%)${veh.rul ? `, remaining useful life ≈ ${Math.round(veh.rul.mean)} h (90%: ${Math.round(veh.rul.lo)}–${Math.round(veh.rul.hi)} h)` : ''}. Corrective task: <a class="mono" data-go="procedure/${f.proc}" href="javascript:">${f.proc}</a>.` : 'No developing fault is predicted.'}</p>
      <div class="row" style="margin-top:8px"><button class="btn sm primary" data-go="twin/${veh.id}">${icon('box', 'sm')}Open twin</button><button class="btn sm" data-go="diagnose?vehicle=${veh.id}">${icon('stethoscope', 'sm')}Diagnose</button></div>`, speak: `${veh.name} is ${veh.status}. ${f ? `Predicted ${f.name}.` : ''}`, grounded: false };
  }
  if (/\b(nmc|pmc|fmc|not mission|mission capable|readiness|grounded|which vehicles|fleet status)\b/.test(ql) && fleet.length) {
    const bad = fleet.filter(v => v.status !== 'FMC').sort((a, b) => a.hi - b.hi);
    return { html: `<p style="margin:0 0 6px">Fleet readiness ${Math.round(state.fleet.readiness * 100)}% · ${state.fleet.counts.FMC} FMC / ${state.fleet.counts.PMC} PMC / ${state.fleet.counts.NMC} NMC.</p>${bad.length ? `<ol>${bad.map(v => `<li><a href="javascript:" data-go="twin/${v.id}"><b>${esc(v.name)}</b></a> <span class="tag ${v.status.toLowerCase()}">${v.status}</span> — ${v.faulty ? esc(FAULT_BY_ID[v.top].name) : 'anomaly'}${v.rul ? `, RUL ≈ ${Math.round(v.rul.mean)} h` : ''}</li>`).join('')}</ol>` : '<p>All vehicles fully mission capable.</p>'}`, speak: `${bad.length} vehicles need attention.`, grounded: false };
  }
  // symptom → differential diagnosis
  const syms = parseSymptoms(q);
  if (syms.some(s => s.present) && !/\bhow (do|to)\b/.test(ql)) {
    const dx = new Diagnoser();
    syms.forEach(s => dx.observe(s.id, s.present));
    const r = dx.ranked().slice(0, 3);
    const t = dx.rankTests()[0];
    return { html: `<p style="margin:0 0 4px">From the symptoms I recognised (${syms.map(s => `${s.present ? '' : 'no '}${esc(s.phrase)}`).join(', ')}), the most likely causes are:</p>
      <ol>${r.map(x => `<li><b>${esc(FAULT_BY_ID[x.id].name)}</b> — ${(x.p * 100).toFixed(0)}% <span class="dim mono" style="font-size:11px">${FAULT_BY_ID[x.id].proc}</span></li>`).join('')}</ol>
      <p style="margin:4px 0 0">Best next check: <b>${esc(t.test.name)}</b> (${t.test.mins} min, ${t.gain.toFixed(2)} bits of information).</p>
      <div class="row" style="margin-top:8px"><button class="btn sm primary" data-go="diagnose?symptoms=${syms.filter(s => s.present).map(s => s.id).join(',')}">${icon('stethoscope', 'sm')}Continue in AI Diagnostics</button></div>`,
      speak: `Most likely ${FAULT_BY_ID[r[0].id].name}. Next check: ${t.test.name}.`, grounded: false };
  }
  if (!hits.length) return { html: `<p style="margin:0">I couldn't find that in the manual. Try naming a component (e.g. “turbo”), a symptom, or a task (“replace the air filter”).</p>`, speak: '' };
  // procedure intent
  const top = hits[0].p;
  const procHit = hits.find(h => h.p.kind === 'procedure' || h.p.kind === 'step');
  if (procHit && (/\b(how|replace|change|steps?|procedure|remove|install|bleed|test|check|service|adjust|charge)\b/.test(ql)) && (procHit === hits[0] || hits[0].s - procHit.s < hits[0].s * 0.35)) {
    const p = PROC_BY_ID[procHit.p.proc];
    const warns = p.steps.filter(s => s.warn).map(s => s.warn);
    return { html: `<p style="margin:0 0 4px"><b>${esc(p.title)}</b> <span class="mono dim" style="font-size:11px">${p.id} · ${p.mins} min</span></p>
      ${warns.length ? `<div class="callout warning"><div class="ct">${icon('octagon-alert', 'sm')}Warning</div><p>${esc(warns[0])}</p></div>` : ''}
      <ol>${p.steps.map(s => `<li><b>${ACT_VERB[s.act]}</b> — ${esc(s.t)}${s.spec ? ` <span class="mono" style="font-size:11.5px">[${esc(s.spec)}]</span>` : ''}</li>`).join('')}</ol>
      <div class="row" style="margin-top:8px"><button class="btn sm primary" data-go="procedure/${p.id}">${icon('list-checks', 'sm')}Guided 3D procedure</button><button class="btn sm" data-go="ar?proc=${p.id}">${icon('scan-line', 'sm')}Open in AR</button></div>`,
      speak: `${p.title}. ${p.steps.length} steps. ${warns[0] ? 'Warning. ' + warns[0] : ''} Step one: ${p.steps[0].t}`, grounded: true };
  }
  // sensor intent
  const sens = SENSORS.find(s => !s.op && ql.includes(s.name.toLowerCase().split(' ')[0]) && ql.includes((s.name.toLowerCase().split(' ')[1] || '').slice(0, 4)));
  const best = sens ? hits.find(h => h.p.sensor === sens.id) || hits[0] : hits[0];
  const extra = hits.filter(h => h !== best).slice(0, 2);
  return { html: `<p style="margin:0"><b>${esc(best.p.title)}.</b> ${esc(best.p.text)}</p>${extra.length ? `<p class="muted" style="margin:6px 0 0;font-size:13px">Related: ${extra.map(h => esc(h.p.title)).join(' · ')}</p>` : ''}${best.p.proc ? `<div class="row" style="margin-top:8px"><button class="btn sm primary" data-go="procedure/${best.p.proc}${best.p.step != null ? '?step=' + best.p.step : ''}">${icon('list-checks', 'sm')}Open ${best.p.proc}</button></div>` : ''}`, speak: best.p.text.split('. ').slice(0, 2).join('. '), grounded: true };
}

const mdLite = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\[(\d+)\]/g, '<sup class="mono">[$1]</sup>').replace(/\n{2,}/g, '</p><p style="margin:6px 0 0">').replace(/\n(\d+)\. /g, '<br>$1. ').replace(/\n- /g, '<br>• ').replace(/\n/g, '<br>');

async function ask(q) {
  q = (q || '').trim();
  if (!q || busy) return;
  ensure();
  input.value = '';
  $('[data-sugg]', drawer).classList.add('hidden');
  addMsg('me', esc(q));
  history.push(q);
  const hits = search(q, 6);
  const local = localAnswer(q, hits);
  const useLLM = state.info?.copilotLLM && hits.length && local.grounded !== false;
  if (useLLM) {
    busy = true;
    const m = addMsg('ai', `<span class="dim mono" style="font-size:12px">${icon('loader', 'sm spin')} Retrieved ${hits.length} passages · asking Claude…</span>`);
    try {
      const ctx = { page: location.hash, vehicle: (location.hash.match(/twin\/(\w+)/) || [])[1] };
      const r = await api.post('/api/copilot', { q, passages: hits.map(h => ({ title: h.p.title, ref: h.p.ref, text: h.p.text })), context: ctx });
      m.innerHTML = `<p style="margin:0">${mdLite(r.answer)}</p>${cites(hits)}<div class="cp-badge">${esc(r.model || 'Claude')} · grounded on retrieved passages</div>`;
      speak(r.answer.replace(/\[\d+\]/g, '').slice(0, 400));
    } catch (e) {
      m.innerHTML = local.html + cites(hits) + `<div class="cp-badge">LLM unavailable (${esc(e.message)}) · local answer</div>`;
      local.speak && speak(local.speak);
    } finally { busy = false; log.scrollTop = log.scrollHeight; }
    return;
  }
  addMsg('ai', local.html + (local.grounded !== false && hits.length ? cites(hits) : '') + `<div class="cp-badge">${local.grounded === false ? 'live fleet data / Bayesian diagnosis' : 'local BM25 retrieval · ' + hits.length + ' passages'}</div>`);
  local.speak && speak(local.speak);
}

export { ask };
