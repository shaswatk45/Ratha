// §05 Training Academy — mastery radar (BKT), recommendations, task catalogue, certificates.
import { icon, esc, $, fmt } from '../core/dom.js';
import { state, on } from '../core/state.js';
import { api } from '../core/net.js';
import { radarSVG } from '../ui/charts.js';
import { SKILLS, PROCEDURES } from '../../shared/procedures.js';
import { COMPONENT_BY_ID, FAULT_BY_ID } from '../../shared/catalog.js';
import { profile, recommend, MASTERED } from '../features/training.js';

export async function mount(page) {
  let filter = 'all';
  function render() {
    const p = profile(), rec = recommend();
    const att = p.attempts;
    const assess = att.filter(a => a.mode === 'assess');
    const avg = assess.length ? assess.reduce((s, a) => s + a.score, 0) / assess.length : null;
    page.innerHTML = `
    <div class="grid" style="grid-template-columns:minmax(0,1fr) minmax(0,1.25fr);gap:16px" data-top>
      <section class="plate"><div class="plate-h"><h3>${icon('radar', 'sm')}Skill mastery · ${esc(state.me?.name || 'Guest')}</h3><span class="fig">BAYESIAN KNOWLEDGE TRACING</span></div>
        <div class="plate-b">${radarSVG(SKILLS.map(s => ({ label: s.name.split(' ')[0], v: p.mastery[s.id] })), { size: 320 })}
          <div class="legend-inline" style="justify-content:center;margin-top:4px"><span><i style="background:var(--s1)"></i>P(skill mastered)</span><span><i style="background:none;border:1.5px dashed var(--ok)"></i>Mastery threshold 95%</span></div></div></section>
      <div class="col" style="gap:16px">
        <div class="grid g3">
          <div class="plate kpi"><span class="lab">${icon('award', 'sm')}Certified skills</span><span class="val">${p.certs.length}<small>/ ${SKILLS.length}</small></span><span class="sub">mastery ≥ ${MASTERED * 100}%</span></div>
          <div class="plate kpi"><span class="lab">${icon('clipboard-check', 'sm')}Assessments</span><span class="val">${assess.length}</span><span class="sub">${avg != null ? 'avg score ' + Math.round(avg * 100) + '%' : 'none yet'}</span></div>
          <div class="plate kpi"><span class="lab">${icon('timer', 'sm')}Practice time</span><span class="val">${Math.round(att.reduce((s, a) => s + (a.seconds || 0), 0) / 60)}<small>min</small></span><span class="sub">${att.length} sessions</span></div>
        </div>
        <section class="plate dark"><div class="plate-h"><h3>${icon('sparkles', 'sm')}Recommended next</h3><span class="fig" style="color:#A6A488">ADAPTIVE</span></div>
          <div class="plate-b"><div class="row wrap" style="gap:16px"><div class="grow"><div class="mono" style="color:var(--signal);font-size:12px">${rec.proc.id}</div><div class="vname" style="font-size:24px;color:#EFE8D2">${esc(rec.proc.title)}</div><div style="color:#B9B79A;font-size:13.5px">${esc(rec.why)}</div></div>
            <div class="row" style="gap:6px"><a class="btn accent" href="#/procedure/${rec.proc.id}?mode=learn">${icon('book-open', 'sm')}Learn</a><a class="btn primary" href="#/procedure/${rec.proc.id}?mode=practice">${icon('hand', 'sm')}Practice</a></div></div></div></section>
        <section class="plate"><div class="plate-h"><h3>${icon('award', 'sm')}Certificates</h3></div><div class="plate-b grid g2" style="gap:10px">${p.certs.length ? p.certs.map(c => `<div class="cert"><span class="stamp ok" style="font-size:16px">CERT</span><div><b class="cond up" style="letter-spacing:.08em">${esc(SKILLS.find(s => s.id === c.skill).name)}</b><div class="mono dim" style="font-size:11px">${new Date(c.ts).toLocaleDateString()} · ${esc(state.me?.name || 'Guest')}</div></div></div>`).join('') : '<div class="empty" style="grid-column:1/-1">Reach 95% mastery in a skill (pass assessments) to earn its certificate.</div>'}</div></section>
      </div>
    </div>

    <div class="shead" style="margin-top:24px"><span class="n">§5.2</span><h2>Task catalogue</h2><span class="rule"></span>
      <div class="seg" data-f><button data-v="all" class="${filter === 'all' ? 'on' : ''}">All</button>${SKILLS.map(s => `<button data-v="${s.id}" class="${filter === s.id ? 'on' : ''}">${esc(s.name.split(' ')[0])}</button>`).join('')}</div></div>
    <div class="proc-grid">${PROCEDURES.filter(x => filter === 'all' || x.skill === filter).map(x => {
      const m = p.mastery[x.skill], best = Math.max(0, ...assess.filter(a => a.proc === x.id).map(a => a.score));
      return `<div class="plate proc-card">
        <div class="pid"><span>${x.id}</span><span class="lvl" title="Level ${x.level}">${[1, 2, 3].map(l => `<i class="${l <= x.level ? 'on' : ''}"></i>`).join('')}</span></div>
        <h4>${esc(x.title)}</h4><p>${esc(x.summary)}</p>
        <div class="row wrap" style="gap:6px"><span class="tag">${icon('timer', 'sm')}${x.mins} min</span><span class="tag">${esc(COMPONENT_BY_ID[x.comp].name)}</span>${x.faults.map(f => `<span class="tag olive">${f}</span>`).join('')}${best ? `<span class="tag ${best >= 0.8 ? 'ok' : 'caution'}">best ${Math.round(best * 100)}%</span>` : ''}</div>
        <div><div class="row" style="justify-content:space-between"><span class="fig-cap">${esc(SKILLS.find(s => s.id === x.skill).name)} mastery</span><span class="mono" style="font-size:11px">${Math.round(m * 100)}%</span></div><div class="meter ticks"><i style="width:${m * 100}%;background:${m >= MASTERED ? 'var(--ok)' : 'var(--olive)'}"></i></div></div>
        <div class="acts"><a class="btn sm" href="#/procedure/${x.id}?mode=learn">${icon('book-open', 'sm')}Learn</a><a class="btn sm" href="#/procedure/${x.id}?mode=practice">${icon('hand', 'sm')}Practice</a><a class="btn sm primary" href="#/procedure/${x.id}?mode=assess">${icon('clipboard-check', 'sm')}Assess</a><a class="btn sm ghost icon" href="#/ar?proc=${x.id}" title="Open in AR">${icon('scan-line', 'sm')}</a></div>
      </div>`;
    }).join('')}</div>

    <div class="grid g2" style="margin-top:16px">
      <section class="plate"><div class="plate-h"><h3>${icon('history', 'sm')}My recent sessions</h3></div><div class="plate-b flush" style="max-height:340px;overflow:auto"><table class="tbl"><thead><tr><th>When</th><th>Task</th><th>Mode</th><th class="num">Score</th><th class="num">Time</th></tr></thead><tbody>${att.slice(0, 30).map(a => `<tr><td class="mono" style="font-size:11.5px">${fmt.ago(a.ts)}</td><td>${esc(a.proc || a.kind || '')}</td><td>${esc(a.mode || a.kind)}</td><td class="num">${a.score != null ? Math.round(a.score * 100) + '%' : '—'}</td><td class="num">${a.seconds ? Math.round(a.seconds / 60) + ' m' : '—'}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">No sessions yet.</td></tr>'}</tbody></table></div></section>
      <section class="plate"><div class="plate-h"><h3>${icon('trophy', 'sm')}Unit leaderboard</h3><span class="fig">ASSESSMENTS + DRILLS</span></div><div class="plate-b flush" data-lb style="max-height:340px;overflow:auto"></div></section>
    </div>`;
    $('[data-f]', page).onclick = e => { const b = e.target.closest('button'); if (b) { filter = b.dataset.v; render(); } };
    if (innerWidth < 1000) $('[data-top]', page).style.gridTemplateColumns = 'minmax(0,1fr)';
    leaderboard();
  }
  async function leaderboard() {
    let res = [];
    try { res = await api.get('/api/results'); } catch { /* offline */ }
    const by = {};
    res.forEach(r => { const k = r.name || 'Guest'; (by[k] ||= { name: k, n: 0, sum: 0, drills: 0, pts: 0 }); if (r.mode === 'assess') { by[k].n++; by[k].sum += r.score; by[k].pts += Math.round(r.score * 100); } if (r.kind === 'challenge') { by[k].drills++; by[k].pts += r.points || 0; } });
    const rows = Object.values(by).sort((a, b) => b.pts - a.pts);
    const box = $('[data-lb]', page); if (!box) return;
    box.innerHTML = `<table class="tbl"><thead><tr><th>#</th><th>Operator</th><th class="num">Assess.</th><th class="num">Avg</th><th class="num">Drills</th><th class="num">Points</th></tr></thead><tbody>${rows.map((r, i) => `<tr><td class="mono">${i + 1}</td><td><b>${esc(r.name)}</b></td><td class="num">${r.n}</td><td class="num">${r.n ? Math.round((r.sum / r.n) * 100) + '%' : '—'}</td><td class="num">${r.drills}</td><td class="num"><b>${r.pts}</b></td></tr>`).join('') || '<tr><td colspan="6" class="empty">No results recorded on the server yet.</td></tr>'}</tbody></table>`;
  }
  render();
  const off = on('me', render);
  return () => off();
}
