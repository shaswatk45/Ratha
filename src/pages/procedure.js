// §05 Procedure — guided 3D task with Learn / Practice / Assess modes, narration, voice and BKT scoring.
import { el, icon, esc, $, $$ } from '../core/dom.js';
import { state } from '../core/state.js';
import { send } from '../core/net.js';
import { go } from '../core/router.js';
import { toast } from '../core/ui.js';
import { registerVoice, speak } from '../core/voice.js';
import { createViewer } from '../three/viewer.js';
import { PART_LABELS } from '../three/vehicle.js';
import { PROC_BY_ID, PROCEDURES, ACT_VERB, SKILLS, specQuestion } from '../../shared/procedures.js';
import { FLEET, VEHICLE_TYPES, COMPONENT_BY_ID, FAULT_BY_ID } from '../../shared/catalog.js';
import { observe, recordAttempt, profile } from '../features/training.js';

export async function mount(page, { params, query }) {
  const proc = PROC_BY_ID[params[0]] || PROCEDURES[1];
  let mode = ['learn', 'practice', 'assess'].includes(query.mode) ? query.mode : 'learn';
  const veh = FLEET.find(v => v.id === query.vehicle);
  let type = veh?.type || query.type || 'APC';
  let idx = Math.min(proc.steps.length - 1, Math.max(0, +query.step || 0));
  let st = [], t0 = Date.now(), finished = false, mcq = null, timerI = null;
  const skill = SKILLS.find(s => s.id === proc.skill);
  const reset = () => { st = proc.steps.map(() => ({ found: false, first: null, errors: 0, mcq: null })); t0 = Date.now(); finished = false; mcq = null; if (mode !== 'learn') idx = 0; };
  reset();

  page.innerHTML = `
  <div class="row wrap" style="margin-bottom:12px">
    <a class="btn sm ghost" href="#/academy">${icon('arrow-left', 'sm')}Academy</a>
    <div><div class="mono" style="font-size:11.5px;color:var(--signal-ink)">${proc.id} · ${esc(skill.name)} · L${proc.level} · ${proc.mins} min</div><div class="vname" style="font-size:20px">${esc(proc.title)}</div></div>
    <span class="sp"></span>
    <div class="seg" data-mode><button data-m="learn">${icon('book-open', 'sm')}Learn</button><button data-m="practice">${icon('hand', 'sm')}Practice</button><button data-m="assess">${icon('clipboard-check', 'sm')}Assess</button></div>
    <select class="input" data-type style="width:auto">${Object.values(VEHICLE_TYPES).map(t => `<option value="${t.id}">${t.name}</option>`).join('')}</select>
    <span class="clock mono" data-timer style="font-size:16px;min-width:56px;text-align:right">0:00</span>
    <button class="btn sm" data-cast title="Send this step to phones in AR">${icon('cast', 'sm')}AR</button>
  </div>
  <div class="proc">
    <section class="plate"><div class="viewport proc-vp" data-vp>
      <div class="vp-hud tl" data-fig></div><div class="vp-hud tr" data-hover></div>
      <div class="vp-hud bl"><span class="pe" data-tools-msg></span></div>
      <div class="vp-tools">
        <button class="btn sm on" data-t="xray">${icon('scan-eye', 'sm')}X-ray</button>
        <button class="btn sm" data-t="explode">${icon('expand', 'sm')}Explode</button>
        <button class="btn sm" data-t="labels">${icon('tag', 'sm')}Callouts</button>
        <button class="btn sm" data-t="focus">${icon('focus', 'sm')}Focus</button>
        <button class="btn sm" data-t="overview">${icon('rotate-ccw', 'sm')}Overview</button>
      </div>
    </div></section>
    <section class="plate"><div class="plate-b step-card" data-card></div></section>
  </div>`;
  $('[data-type]', page).value = type;

  const viewer = createViewer($('[data-vp]', page), { type, hullNo: veh?.hull || '', callouts: false, onPick: pick, onHover: h => { $('[data-hover]', page).innerHTML = h && mode === 'learn' ? `<span class="tag ink">${esc(h.label)}</span>` : ''; } });
  viewer.model.setXray(true);

  // ---- part animation state (cumulative up to current step) ----
  function applyState(i) {
    const m = viewer.model;
    m.resetParts();
    const removed = {};
    for (let k = 0; k <= i; k++) {
      const s = proc.steps[k];
      if (mode !== 'learn' && k === i && !st[k].found) break;       // don't reveal before identification
      if (s.act === 'remove' && s.anim) { removed[s.part] = s.anim; m.movePart(s.part, s.anim.dir, s.anim.dist, true); }
      if (s.act === 'install' && removed[s.part]) { m.movePart(s.part, removed[s.part].dir, removed[s.part].dist, false); delete removed[s.part]; }
    }
  }

  function focusStep(ms = 900) {
    const s = proc.steps[idx];
    if (mode === 'learn' || st[idx].found) viewer.focus(s.part, { ms });
    else viewer.focus(s.part.split('.')[0], { ms });
  }

  const partLabel = p => PART_LABELS[p] || p;
  const fmtTime = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  function renderCard() {
    const s = proc.steps[idx], n = proc.steps.length, card = $('[data-card]', page);
    $$('[data-mode] button', page).forEach(b => b.classList.toggle('on', b.dataset.m === mode));
    $('[data-fig]', page).textContent = `FIG 7 · ${proc.id} · STEP ${idx + 1}/${n} · ${partLabel(s.part).toUpperCase()}`;
    if (finished) return renderSummary();
    const learn = mode === 'learn', found = st[idx].found;
    const showPart = learn || found;
    viewer.model.highlight(showPart ? [s.part] : st[idx].errors >= 3 && mode === 'practice' ? [s.part] : st[idx].errors >= 2 && mode === 'practice' ? [s.part.split('.')[0]] : []);
    card.innerHTML = `
      <div class="row" style="align-items:flex-end;justify-content:space-between"><div class="step-no">${String(idx + 1).padStart(2, '0')}<small>/ ${String(n).padStart(2, '0')}</small></div><span class="tag ${s.act === 'remove' ? 'signal' : s.act === 'install' ? 'olive' : 'ink'}">${ACT_VERB[s.act]}</span></div>
      <div class="stepper">${proc.steps.map((_, k) => `<i data-k="${k}" class="${k === idx ? 'cur' : st[k].found || (learn && k < idx) ? (st[k].first === false ? 'err' : 'done') : ''}" title="Step ${k + 1}"></i>`).join('')}</div>
      ${!learn && !found ? `<div class="task-prompt">${icon('crosshair')}${mode === 'practice' ? `Select the <u>${esc(partLabel(s.part))}</u> in the 3D view` : 'Select the part this step acts on'}</div>` : ''}
      <p class="step-text">${esc(s.t)}</p>
      ${s.warn ? `<div class="callout warning"><div class="ct">${icon('octagon-alert', 'sm')}Warning</div><p>${esc(s.warn)}</p></div>` : ''}
      ${s.caution ? `<div class="callout caution"><div class="ct">${icon('triangle-alert', 'sm')}Caution</div><p>${esc(s.caution)}</p></div>` : ''}
      ${showPart ? `<dl class="step-meta"><dt>Part</dt><dd>${esc(partLabel(s.part))}</dd>${s.tool ? `<dt>Tool</dt><dd>${esc(s.tool)}</dd>` : ''}${s.spec && (learn || st[idx].mcq != null) ? `<dt>Spec</dt><dd><b>${esc(s.spec)}</b></dd>` : ''}</dl>` : ''}
      ${s.note && showPart ? `<div class="callout note"><div class="ct">${icon('info', 'sm')}Note</div><p>${esc(s.note)}</p></div>` : ''}
      <div data-mcq></div><div data-fb></div>
      <span class="sp"></span>
      <div class="row" style="margin-top:14px;gap:8px">
        <button class="btn" data-nav="back" ${idx === 0 || !learn ? 'disabled' : ''}>${icon('chevron-left', 'sm')}Back</button>
        <button class="btn ghost" data-nav="say" title="Repeat (voice: “repeat”)">${icon('volume-2', 'sm')}</button>
        ${mode === 'practice' && !found ? `<button class="btn ghost" data-nav="hint">${icon('lightbulb', 'sm')}Hint</button>` : ''}
        <span class="sp"></span>
        <button class="btn accent" data-nav="next" ${!learn && (!found || (s.spec && st[idx].mcq == null)) ? 'disabled' : ''}>${idx === n - 1 ? (learn ? 'Finish' : 'Submit') : 'Next'}${icon('chevron-right', 'sm')}</button>
      </div>
      <div class="fig-cap" style="margin-top:10px">${learn ? 'Voice: “next” · “back” · “repeat” · “what tool”' : 'Voice: “select &lt;part name&gt;” · “repeat” · “next”'}</div>`;
    if (!learn && found && s.spec && st[idx].mcq == null) renderMCQ();
    progress();
  }

  function renderMCQ() {
    mcq = specQuestion(proc, idx);
    if (!mcq) return;
    const box = $('[data-mcq]', page);
    box.innerHTML = `<div class="fig-cap" style="margin-top:8px">${esc(mcq.q)}</div><div class="mcq">${mcq.options.map((o, i) => `<button data-o="${i}">${String.fromCharCode(65 + i)}. ${esc(o)}</button>`).join('')}</div>`;
  }

  function feedback(html, kind = 'note') { const b = $('[data-fb]', page); if (b) b.innerHTML = `<div class="callout ${kind}" style="margin-top:8px"><p>${html}</p></div>`; }

  function pick(hit) {
    if (mode === 'learn' || finished || !hit) { if (hit && mode === 'learn') $('[data-hover]', page).innerHTML = `<span class="tag ink">${esc(partLabel(hit.part))}</span>`; return; }
    const s = proc.steps[idx], ss = st[idx];
    if (ss.found) return;
    if (hit.part === s.part) {
      ss.found = true; if (ss.first == null) ss.first = true;
      applyState(idx); renderCard(); focusStep(700);
      feedback(`${icon('circle-check', 'sm')} Correct — <b>${esc(partLabel(s.part))}</b>.`, 'note');
      if (!s.spec) { const r = observe(proc.skill, ss.first); notifyCert(r); }
    } else {
      ss.errors++; ss.first = false;
      renderCard();
      feedback(`${icon('circle-x', 'sm')} That is the <b>${esc(partLabel(hit.part) || 'hull')}</b>.${mode === 'practice' ? (ss.errors >= 2 ? ' Hint shown in orange.' : ' Try again.') : ''}`, 'caution');
    }
  }

  function notifyCert(r) { if (r.newCert) toast({ title: 'Certificate earned', body: `${esc(skill.name)} mastered (${Math.round(r.after * 100)}%).`, level: 'ok', timeout: 9000 }); }

  function say(force = true) {
    const s = proc.steps[idx];
    speak(`Step ${idx + 1}. ${s.t} ${s.warn ? 'Warning. ' + s.warn : ''} ${s.caution ? 'Caution. ' + s.caution : ''} ${mode === 'learn' && s.spec ? 'Specification: ' + s.spec : ''}`, { force });
  }

  function goto(i) {
    idx = Math.max(0, Math.min(proc.steps.length - 1, i));
    applyState(idx); renderCard(); focusStep();
    if (mode === 'learn') say(false);
  }

  async function next() {
    const n = proc.steps.length;
    if (mode !== 'learn' && (!st[idx].found || (proc.steps[idx].spec && st[idx].mcq == null))) return;
    if (idx < n - 1) return goto(idx + 1);
    // finish
    finished = true;
    const seconds = Math.round((Date.now() - t0) / 1000);
    if (mode === 'learn') {
      const r = observe(proc.skill, true);  // a completed walk-through counts as one learning opportunity
      await recordAttempt({ kind: 'procedure', proc: proc.id, mode, score: null, seconds, steps: n });
      notifyCert(r);
    } else {
      const correct = st.filter((x, k) => x.first && (proc.steps[k].spec ? x.mcq : true)).length;
      const score = correct / n;
      await recordAttempt({ kind: 'procedure', proc: proc.id, mode, score, seconds, steps: n, errors: st.reduce((a, x) => a + x.errors, 0) });
      if (mode === 'assess') speak(`Assessment complete. Score ${Math.round(score * 100)} percent.`, { force: true });
    }
    renderCard();
  }

  function renderSummary() {
    const n = proc.steps.length, seconds = Math.round((Date.now() - t0) / 1000);
    const p = profile(), m = p.mastery[proc.skill];
    const correct = st.filter((x, k) => x.first && (proc.steps[k].spec ? x.mcq : true)).length, errors = st.reduce((a, x) => a + x.errors, 0);
    const score = mode === 'learn' ? null : correct / n;
    viewer.model.highlight([]); viewer.frameAll();
    $('[data-card]', page).innerHTML = `
      <div class="fig-cap">${mode === 'learn' ? 'Walk-through complete' : mode === 'practice' ? 'Practice complete' : 'Assessment result'}</div>
      ${score != null ? `<div class="row" style="gap:16px;align-items:center;margin:10px 0"><div class="scorebig">${Math.round(score * 100)}<small style="font-size:30px">%</small></div>${mode === 'assess' ? `<span class="stamp ${score >= 0.8 ? 'ok' : ''}">${score >= 0.8 ? 'PASS' : 'RETRAIN'}</span>` : ''}</div>` : `<div class="vname" style="font-size:28px;margin:10px 0">${n} steps reviewed</div>`}
      <dl class="kv"><dt>Time</dt><dd class="mono">${fmtTime(seconds)} (book ${proc.mins} min)</dd>${score != null ? `<dt>First-try correct</dt><dd class="mono">${correct}/${n}</dd><dt>Wrong selections</dt><dd class="mono">${errors}</dd>` : ''}<dt>${esc(skill.name)}</dt><dd><div class="meter ticks" style="margin-top:6px"><i style="width:${m * 100}%;background:${m >= 0.95 ? 'var(--ok)' : 'var(--olive)'}"></i></div><span class="mono" style="font-size:11px">P(mastered) = ${Math.round(m * 100)}%</span></dd></dl>
      <div class="callout ai"><div class="ct">${icon('brain', 'sm')}Knowledge tracing</div><p>Each step answered first time without error raises the probability that you have mastered <b>${esc(skill.name)}</b>; a miss lowers it (slip/guess-aware Bayesian update).</p></div>
      <span class="sp"></span>
      <div class="row wrap" style="gap:8px;margin-top:14px"><button class="btn" data-again>${icon('rotate-ccw', 'sm')}Again</button>${mode !== 'assess' ? `<button class="btn primary" data-assess>${icon('clipboard-check', 'sm')}Take assessment</button>` : ''}<a class="btn accent" href="#/academy">${icon('graduation-cap', 'sm')}Academy</a></div>`;
    progress(true);
  }

  function progress(done = false) {
    const n = proc.steps.length;
    send({ type: 'progress', data: { proc: proc.id, title: proc.title, mode, step: idx + 1, total: n, errors: st.reduce((a, x) => a + x.errors, 0), done, score: done && mode !== 'learn' ? st.filter(x => x.first).length / n : null } });
  }

  // ---- events ----
  $('[data-card]', page).addEventListener('click', e => {
    const nav = e.target.closest('[data-nav]')?.dataset.nav;
    if (nav === 'next') next();
    if (nav === 'back') goto(idx - 1);
    if (nav === 'say') say(true);
    if (nav === 'hint') { st[idx].errors = Math.max(2, st[idx].errors + 1); st[idx].first = false; renderCard(); }
    const k = e.target.closest('.stepper i'); if (k && mode === 'learn') goto(+k.dataset.k);
    const o = e.target.closest('[data-o]');
    if (o && mcq && st[idx].mcq == null) {
      const ok = +o.dataset.o === mcq.answer;
      st[idx].mcq = ok;
      $$('.mcq button', page).forEach((b, i) => { b.disabled = true; if (i === mcq.answer) b.classList.add('right'); else if (+b.dataset.o === +o.dataset.o) b.classList.add('wrong'); });
      const r = observe(proc.skill, !!st[idx].first && ok); notifyCert(r);
      $('[data-nav=next]', page).disabled = false;
      feedback(ok ? `${icon('circle-check', 'sm')} Correct specification.` : `${icon('circle-x', 'sm')} The specification is <b>${esc(proc.steps[idx].spec)}</b>.`, ok ? 'note' : 'caution');
    }
    if (e.target.closest('[data-again]')) { reset(); applyState(idx); renderCard(); focusStep(); }
    if (e.target.closest('[data-assess]')) setMode('assess');
  });
  function setMode(m) { mode = m; history.replaceState(null, '', `#/procedure/${proc.id}?mode=${m}${veh ? '&vehicle=' + veh.id : ''}`); reset(); applyState(idx); renderCard(); focusStep(); if (m === 'learn') say(false); }
  $('[data-mode]', page).onclick = e => { const b = e.target.closest('button'); if (b && b.dataset.m !== mode) setMode(b.dataset.m); };
  $('[data-type]', page).onchange = e => { type = e.target.value; viewer.setType(type); viewer.model.setXray(true); $('[data-t=xray]', page).classList.add('on'); applyState(idx); renderCard(); setTimeout(focusStep, 50); };
  $('.vp-tools', page).onclick = e => {
    const b = e.target.closest('[data-t]'); if (!b) return; const m = viewer.model, t = b.dataset.t;
    if (t === 'xray') { m.setXray(!m.xray); b.classList.toggle('on', m.xray); }
    if (t === 'explode') { m.setExplode(!m.explodeTarget); b.classList.toggle('on', !!m.explodeTarget); }
    if (t === 'labels') { const on2 = !b.classList.contains('on'); viewer.setLabels(on2); b.classList.toggle('on', on2); }
    if (t === 'focus') focusStep();
    if (t === 'overview') viewer.frameAll();
  };
  $('[data-cast]', page).onclick = () => { send({ type: 'cast', payload: { proc: proc.id, step: idx, vehicle: veh?.id || null, type, label: `${proc.id} · step ${idx + 1}: ${proc.steps[idx].t.slice(0, 60)}…`, auto: true } }); toast({ title: 'Sent to phones', body: 'Phones in AR Field Mode will show this step.', level: 'signal' }); };

  timerI = setInterval(() => { if (!finished) $('[data-timer]', page).textContent = fmtTime((Date.now() - t0) / 1000); }, 500);

  const offVoice = registerVoice([
    { re: /^(next|next step|continue|done|ok next)$/, label: 'next step', run: () => next() },
    { re: /^(back|previous|previous step|go back)$/, label: 'previous step', run: () => mode === 'learn' && goto(idx - 1) },
    { phrases: ['repeat', 'say again', 'read step'], label: 'repeat step', run: () => say(true) },
    { phrases: ['what tool', 'which tool', 'tools needed'], label: 'what tool', run: () => speak(proc.steps[idx].tool ? `Use ${proc.steps[idx].tool}.` : `Tools for this task: ${proc.tools.join(', ')}.`, { force: true }) },
    { phrases: ['hint'], label: 'hint', run: () => { if (mode === 'practice') { st[idx].errors = Math.max(2, st[idx].errors + 1); st[idx].first = false; renderCard(); } } },
    { re: /^(?:select|pick|choose|this is the|identify)\s+(?:the\s+)?(.+)$/, label: 'select <part>', run: m => {
      const words = m[1].split(/\s+/).filter(w => w.length > 2);
      const comp = proc.steps[idx].part.split('.')[0];
      const cands = Object.entries(PART_LABELS).map(([k, v]) => ({ k, s: words.filter(w => v.toLowerCase().includes(w)).length + (k.startsWith(comp) ? 0.5 : 0) })).sort((a, b) => b.s - a.s);
      if (cands[0]?.s >= 1) pick({ part: cands[0].k, comp: cands[0].k.split('.')[0] });
    } },
  ]);

  applyState(idx); renderCard(); setTimeout(() => focusStep(0), 30);
  if (mode === 'learn') setTimeout(() => say(false), 600);
  return () => { clearInterval(timerI); offVoice(); viewer.dispose(); speechSynthesis?.cancel?.(); };
}
