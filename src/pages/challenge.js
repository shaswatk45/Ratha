// §06 Fault-Finding Drill — hidden fault, tests cost time, scored against the AI-optimal path.
import { icon, esc, $ } from '../core/dom.js';
import { state } from '../core/state.js';
import { speak } from '../core/voice.js';
import { FLEET, FAULT_BY_ID, VEHICLE_TYPES } from '../../shared/catalog.js';
import { SYMPTOMS, TESTS, PRIORS, SYMPTOM_BY_ID, TEST_BY_ID } from '../../shared/knowledge.js';
import { Diagnoser, DX_FAULTS, oracle, optimalPath, entropy } from '../../shared/diagnosis.js';
import { recordAttempt } from '../features/training.js';

const LEVELS = {
  recruit: { name: 'Recruit', reported: 2, ai: true, desc: 'Two reported symptoms · AI advisor available' },
  tech: { name: 'Technician', reported: 1, ai: true, desc: 'One reported symptom · AI advisor costs points' },
  expert: { name: 'Expert', reported: 1, ai: false, desc: 'One vague symptom · no AI advisor' },
};
const pickWeighted = w => { let r = Math.random() * Object.values(w).reduce((a, b) => a + b, 0); for (const [k, v] of Object.entries(w)) { r -= v; if (r <= 0) return k; } return Object.keys(w)[0]; };

export async function mount(page) {
  let level = 'tech', g = null;

  function briefing() {
    page.innerHTML = `
    <div class="grid" style="grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:16px" data-g>
      <section class="plate dark"><div class="plate-b" style="padding:28px">
        <div class="hero-kicker">Collective drill · TC 9-RATHA</div>
        <div class="vname" style="font-size:44px;color:#EFE8D2;margin:10px 0 6px">Fault-Finding Drill</div>
        <p style="color:#B9B79A;max-width:58ch;margin:0">A vehicle arrives with a crew complaint. One hidden fault is the cause. Question the crew and run workshop tests — every test costs technician time. Declare your diagnosis when you are sure. You are scored on correctness and on how close your time is to the <b style="color:#EFE8D2">AI-optimal troubleshooting path</b> (greedy expected-information-gain planner).</p>
        <div class="row wrap" style="margin-top:22px;gap:10px">${Object.entries(LEVELS).map(([k, l]) => `<button class="btn ${k === level ? 'accent' : 'ghost'}" style="${k === level ? '' : 'color:#E6DEC6;border-color:rgba(230,222,198,.3)'}" data-l="${k}">${l.name}</button>`).join('')}</div>
        <div class="mono" style="color:#A6A488;font-size:12px;margin-top:8px">${LEVELS[level].desc}</div>
        <button class="btn accent lg" style="margin-top:22px" data-start>${icon('play')}Start drill</button>
      </div></section>
      <section class="plate"><div class="plate-h"><h3>${icon('scale', 'sm')}Scoring</h3></div><div class="plate-b">
        <dl class="kv"><dt>Correct</dt><dd>Up to <b>1000</b> points × time efficiency (AI-optimal minutes ÷ your minutes)</dd><dt>Wrong</dt><dd>0 points — the vehicle goes back out with the fault</dd><dt>Crew question</dt><dd>1 minute each</dd><dt>Workshop test</dt><dd>5–45 minutes (book time)</dd><dt>AI advisor</dt><dd>−25% of points once opened (Technician)</dd></dl>
        <div class="callout note"><div class="ct">${icon('info', 'sm')}Note</div><p>Test results are drawn from the same likelihood model as the diagnosis engine, so a test can occasionally miss (false negative) — just like in the workshop.</p></div>
      </div></section>
    </div>`;
    if (innerWidth < 900) $('[data-g]', page).style.gridTemplateColumns = 'minmax(0,1fr)';
    page.onclick = e => { const b = e.target.closest('[data-l]'); if (b) { level = b.dataset.l; briefing(); } if (e.target.closest('[data-start]')) start(); };
  }

  function start() {
    const truth = pickWeighted(PRIORS);
    const veh = FLEET[Math.floor(Math.random() * FLEET.length)];
    // crew-reported symptoms: present under the truth, most characteristic first
    const present = SYMPTOMS.filter(s => oracle(s.id, truth)).sort((a, b) => (b.lik[truth] || 0) - (a.lik[truth] || 0));
    let reported = present.slice(0, LEVELS[level].reported);
    if (level === 'expert' && present.length > 1) reported = [present[present.length - 1]];
    if (!reported.length) reported = [SYMPTOMS.filter(s => s.lik[truth]).sort((a, b) => b.lik[truth] - a.lik[truth])[0]];
    g = { truth, veh, reported: reported.map(s => s.id), answers: {}, log: [], minutes: 0, aiUsed: false, t0: Date.now(), declared: null };
    reported.forEach(s => (g.answers[s.id] = true));
    speak(`Drill started. ${veh.name}. Crew reports: ${reported.map(s => s.label).join(', and ')}.`);
    play();
  }

  function dxNow() { const d = new Diagnoser(); Object.entries(g.answers).forEach(([k, v]) => d.observe(k, v)); return d; }

  function play() {
    const d = dxNow(), lv = LEVELS[level];
    page.innerHTML = `
    <div class="grid" style="grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:16px" data-g>
      <div class="col" style="gap:16px">
        <div class="ticket"><div class="fig-cap">${esc(g.veh.name)} · ${esc(VEHICLE_TYPES[g.veh.type].name)} · hull ${g.veh.hull}</div>
          <div class="complaint">“${g.reported.map(id => SYMPTOM_BY_ID[id].label).join('. ')}.”</div>
          <div class="row wrap" style="gap:18px;margin-top:6px"><div><div class="fig-cap">Technician time</div><div class="clockbig">${g.minutes}<small style="font-size:18px" class="dim"> min</small></div></div><div><div class="fig-cap">Evidence</div><div class="clockbig">${Object.keys(g.answers).length}</div></div><span class="sp"></span>
            <div class="col" style="gap:6px;min-width:240px"><select class="input" data-decl><option value="">Declare diagnosis…</option>${DX_FAULTS.map(f => `<option value="${f}">${esc(FAULT_BY_ID[f].name)}</option>`).join('')}</select><button class="btn accent" data-submit>${icon('flag', 'sm')}Submit diagnosis</button></div></div></div>
        <section class="plate"><div class="plate-h"><h3>${icon('flask-conical', 'sm')}Workshop tests</h3><span class="fig">CLICK TO RUN · COSTS BOOK TIME</span></div><div class="plate-b grid g2" style="gap:8px">${TESTS.map(t => { const done = t.id in g.answers; return `<button class="test-card" style="text-align:left;cursor:${done ? 'default' : 'pointer'};${done ? `border-color:${g.answers[t.id] ? 'var(--red)' : 'var(--ok)'}` : ''}" data-t="${t.id}" ${done ? 'disabled' : ''}><h5 style="font-size:14px">${esc(t.name)}</h5><div class="meta"><span>${icon('timer', 'sm')} ${t.mins} min</span>${done ? `<b style="color:${g.answers[t.id] ? 'var(--red)' : 'var(--ok)'}">${esc(g.answers[t.id] ? t.pos : t.neg)}</b>` : `<span>${esc(t.tool)}</span>`}</div></button>`; }).join('')}</div></section>
      </div>
      <div class="col" style="gap:16px">
        <section class="plate"><div class="plate-h"><h3>${icon('message-circle-question', 'sm')}Question the crew</h3><span class="fig">1 MIN EACH</span></div><div class="plate-b chips">${SYMPTOMS.map(s => { const v = g.answers[s.id]; return `<span class="chip ${v === true ? 'yes' : v === false ? 'no' : ''}" data-s="${s.id}" title="${v == null ? 'Ask' : v ? 'Crew: yes' : 'Crew: no'}">${icon(s.icon, 'sm')}${esc(s.label)}</span>`; }).join('')}</div></section>
        <section class="plate"><div class="plate-h"><h3>${icon('brain', 'sm')}AI advisor</h3><span class="tools">${lv.ai ? `<button class="btn sm ${g.aiUsed ? 'on' : ''}" data-ai>${g.aiUsed ? 'Visible' : 'Reveal'}${level === 'tech' && !g.aiUsed ? ' (−25%)' : ''}</button>` : '<span class="tag">disabled</span>'}</span></div>
          <div class="plate-b">${g.aiUsed ? `${d.ranked().slice(0, 4).map((r, i) => `<div class="post-row ${i === 0 ? 'top' : ''}"><span class="rk">${i + 1}</span><span>${esc(FAULT_BY_ID[r.id].name)}</span><span class="v">${(r.p * 100).toFixed(0)}%</span><span></span><div class="pb"><i style="width:${r.p * 100}%"></i></div></div>`).join('')}<div class="callout ai"><div class="ct">${icon('sparkles', 'sm')}Next best test</div><p>${esc(d.rankTests()[0]?.test.name || '—')}</p></div>` : `<p class="dim" style="margin:0;font-size:13px">${lv.ai ? 'Reveal the Bayesian posterior and the next-best test.' : 'Expert drills are unassisted.'}</p>`}</div></section>
        <section class="plate"><div class="plate-h"><h3>${icon('history', 'sm')}Log</h3></div><div class="plate-b trace">${g.log.slice().reverse().map(l => `<div><span class="${l.v ? 'pos' : 'neg'}">${l.v ? '＋' : '－'}</span><span class="grow">${esc(l.label)}</span><span class="dim">+${l.m}m</span></div>`).join('') || '<span class="dim">Nothing yet.</span>'}</div></section>
      </div>
    </div>`;
    if (innerWidth < 1000) $('[data-g]', page).style.gridTemplateColumns = 'minmax(0,1fr)';
    page.onclick = e => {
      const t = e.target.closest('[data-t]');
      if (t && !(t.dataset.t in g.answers)) { const T = TEST_BY_ID[t.dataset.t], v = oracle(T.id, g.truth); g.answers[T.id] = v; g.minutes += T.mins; g.log.push({ label: `${T.name}: ${v ? T.pos : T.neg}`, v, m: T.mins }); return play(); }
      const s = e.target.closest('[data-s]');
      if (s && !(s.dataset.s in g.answers)) { const v = oracle(s.dataset.s, g.truth); g.answers[s.dataset.s] = v; g.minutes += 1; g.log.push({ label: `Crew: ${v ? 'yes' : 'no'} — ${SYMPTOM_BY_ID[s.dataset.s].label}`, v, m: 1 }); return play(); }
      if (e.target.closest('[data-ai]')) { g.aiUsed = true; return play(); }
      if (e.target.closest('[data-submit]')) { const f = $('[data-decl]', page).value; if (f) finish(f); }
    };
  }

  async function finish(declared) {
    g.declared = declared;
    const correct = declared === g.truth;
    const opt = optimalPath(g.truth, g.reported);
    const eff = Math.min(1, (opt.minutes + 5) / (g.minutes + 5));
    let points = correct ? Math.round(1000 * eff) : 0;
    if (correct && g.aiUsed && level === 'tech') points = Math.round(points * 0.75);
    const seconds = Math.round((Date.now() - g.t0) / 1000);
    await recordAttempt({ kind: 'challenge', mode: 'drill', level, truth: g.truth, declared, correct, minutes: g.minutes, optimalMinutes: opt.minutes, points, seconds, score: correct ? eff : 0 });
    speak(correct ? `Correct. ${FAULT_BY_ID[g.truth].name}. ${points} points.` : `Incorrect. The fault was ${FAULT_BY_ID[g.truth].name}.`, { force: true });
    const d = dxNow(), F = FAULT_BY_ID[g.truth];
    page.innerHTML = `
    <section class="verdict plate" style="margin-bottom:16px"><span class="stamp ${correct ? 'ok' : ''}">${correct ? 'CORRECT' : 'MISSED'}</span>
      <div><div class="fig-cap">Hidden fault</div><div class="vname" style="font-size:28px">${esc(F.name)}</div><div class="muted">You declared: <b>${esc(FAULT_BY_ID[declared].name)}</b> · your posterior for the truth: ${(d.posterior()[g.truth] * 100).toFixed(0)}%</div></div>
      <div style="text-align:right"><div class="scorebig">${points}</div><div class="fig-cap">points · efficiency ${Math.round(eff * 100)}%</div></div></section>
    <div class="cmp">
      <section class="plate"><div class="plate-h"><h3>${icon('user-round', 'sm')}Your path · ${g.minutes} min</h3></div><div class="plate-b path">${g.log.map((l, i) => `<div class="st"><b>${i + 1}</b><span>${esc(l.label)}</span><span class="mono dim">${l.m}m</span></div>`).join('') || '<span class="dim">Declared without further evidence.</span>'}</div></section>
      <section class="plate"><div class="plate-h"><h3>${icon('brain', 'sm')}AI-optimal path · ${opt.minutes} min</h3><span class="fig">MAX EXPECTED INFO GAIN / MIN</span></div><div class="plate-b path">${opt.path.map((p, i) => `<div class="st"><b>${i + 1}</b><span>${esc(TEST_BY_ID[p.id].name)} → ${p.outcome ? 'positive' : 'negative'} <span class="dim mono">P(truth) ${(p.p * 100).toFixed(0)}%</span></span><span class="mono dim">${p.mins}m</span></div>`).join('') || '<span class="dim">The reported symptoms alone were conclusive.</span>'}
        <div class="fig-cap" style="margin-top:6px">Planner stops at ≥90% posterior. Final: ${esc(FAULT_BY_ID[opt.final.id].name)} ${(opt.final.p * 100).toFixed(0)}%.</div></div></section>
    </div>
    <div class="row wrap" style="margin-top:16px;gap:8px"><button class="btn accent" data-again>${icon('rotate-ccw', 'sm')}New drill</button><a class="btn primary" href="#/procedure/${F.proc}?mode=learn">${icon('list-checks', 'sm')}Learn repair · ${F.proc}</a><a class="btn" href="#/academy">${icon('trophy', 'sm')}Leaderboard</a></div>`;
    page.onclick = e => { if (e.target.closest('[data-again]')) start(); };
  }

  briefing();
  return () => { page.onclick = null; };
}
