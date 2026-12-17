// RATHA — trainee model: Bayesian Knowledge Tracing per skill, attempt history, recommendations.
import { state, prefs } from '../core/state.js';
import { api } from '../core/net.js';
import { SKILLS, PROCEDURES } from '../../shared/procedures.js';
import { BKT_PARAMS, bktUpdate, MASTERED } from '../../shared/bkt.js';

const key = () => 'trainee.' + (state.me?.name || 'Guest').toLowerCase().replace(/\W+/g, '_');

export function profile() {
  const p = prefs.get(key(), null) || { mastery: {}, attempts: [], certs: [] };
  for (const s of SKILLS) if (p.mastery[s.id] == null) p.mastery[s.id] = BKT_PARAMS.pInit;
  return p;
}
function save(p) { prefs.set(key(), p); }

/** Apply one observed opportunity (correct / incorrect) to a skill. Returns { before, after, mastered }. */
export function observe(skill, correct) {
  const p = profile();
  const before = p.mastery[skill];
  const after = bktUpdate(before, correct);
  p.mastery[skill] = after;
  let newCert = false;
  if (after >= MASTERED && !p.certs.some(c => c.skill === skill)) { p.certs.push({ skill, ts: Date.now() }); newCert = true; }
  save(p);
  return { before, after, mastered: after >= MASTERED, newCert };
}

export async function recordAttempt(rec) {
  const p = profile();
  const full = { ...rec, ts: Date.now(), name: state.me?.name || 'Guest', role: state.me?.role || 'trainee' };
  p.attempts.unshift(full);
  p.attempts.length = Math.min(p.attempts.length, 200);
  save(p);
  try { await api.post('/api/results', full); } catch { /* offline: kept locally */ }
  return full;
}

export function recommend() {
  const p = profile();
  const done = new Set(p.attempts.filter(a => a.mode === 'assess' && a.score >= 0.8).map(a => a.proc));
  if ((p.mastery.safety ?? 0) < 0.6) return { proc: PROCEDURES[0], why: 'Safety & LOTO is a prerequisite for every task.' };
  const maxLevel = 1 + Math.floor(Object.values(p.mastery).filter(v => v >= 0.6).length / 2);
  const cands = PROCEDURES.filter(x => x.level <= maxLevel && !done.has(x.id)).sort((a, b) => p.mastery[a.skill] - p.mastery[b.skill] || a.level - b.level);
  const pick = cands[0] || PROCEDURES.slice().sort((a, b) => p.mastery[a.skill] - p.mastery[b.skill])[0];
  return { proc: pick, why: `Lowest mastery skill: ${SKILLS.find(s => s.id === pick.skill).name} (${Math.round(p.mastery[pick.skill] * 100)}%). Level ${pick.level} unlocked.` };
}

export { MASTERED };
