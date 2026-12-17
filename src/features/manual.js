// RATHA — the "technical manual" corpus (generated from the domain catalogue) + BM25 retrieval.
import { VEHICLE_TYPES, COMPONENTS, SENSORS, FAULTS, COMPONENT_BY_ID } from '../../shared/catalog.js';
import { SYMPTOMS, TESTS } from '../../shared/knowledge.js';
import { PROCEDURES, ACT_VERB } from '../../shared/procedures.js';

const STOP = new Set('a an the of to in on for and or is are was were be been it its this that with as at by from how what why when which who do does did can i my we our you your me should would could will there their than then into out up down if not no yes so very too just about any some get got have has had'.split(' '));
const stem = w => w.replace(/(ing|ed|es|s)$/, '').replace(/(.)\1$/, '$1');
export const tokens = s => String(s).toLowerCase().replace(/[^a-z0-9°\s-]/g, ' ').split(/[\s-]+/).filter(w => w.length > 1 && !STOP.has(w)).map(stem);

function build() {
  const P = [];
  const add = (p) => P.push(p);
  for (const t of Object.values(VEHICLE_TYPES)) add({ kind: 'vehicle', title: `${t.name} — ${t.role}`, ref: `TM VEH ${t.id}`, text: `${t.blurb} Crew ${t.crew}. Mass ${t.mass}. Engine ${t.engine}. ${t.drive}.` });
  for (const c of COMPONENTS) {
    const sens = SENSORS.filter(s => s.comp === c.id).map(s => s.name).join(', ');
    const fl = FAULTS.filter(f => f.comp === c.id).map(f => f.name).join(', ');
    add({ kind: 'component', comp: c.id, title: c.name, ref: `TM ${c.code}`, text: `${c.desc} Sub-assemblies: ${c.parts.map(p => p.replace(/_/g, ' ')).join(', ')}. Monitored by: ${sens || 'no dedicated sensor'}. Failure modes: ${fl || 'none modelled'}.` });
  }
  for (const s of SENSORS) {
    if (s.op) continue;
    const lim = s.warn != null ? (s.low ? `Low-side limits: caution below ${s.warn} ${s.unit}, critical below ${s.crit} ${s.unit}.` : `Caution above ${s.warn} ${s.unit}, critical above ${s.crit} ${s.unit}.`) : 'No fixed alarm limit; interpreted relative to the learned baseline for the current load, speed and ambient temperature.';
    add({ kind: 'sensor', sensor: s.id, comp: s.comp, title: `Sensor · ${s.name}`, ref: `TM SNS ${s.id.toUpperCase()}`, text: `${s.name} (${s.unit}) on the ${COMPONENT_BY_ID[s.comp]?.name || 'vehicle'}. ${lim} The AI compares each reading with the expected value for the operating condition (normal ${s.name.toLowerCase()} depends on rpm, load and ambient).` });
  }
  for (const f of FAULTS.slice(1)) {
    const sym = SYMPTOMS.filter(s => (s.lik[f.id] || 0) >= 0.5).map(s => s.label.toLowerCase());
    const tst = TESTS.filter(t => (t.lik[f.id] || 0) >= 0.6).sort((a, b) => b.lik[f.id] - a.lik[f.id]).map(t => `${t.name} (${t.mins} min, ${t.tool})`);
    add({ kind: 'fault', fault: f.id, comp: f.comp, proc: f.proc, title: `Fault · ${f.name}`, ref: `TM FLT ${f.id}`, text: `${f.blurb} Typical symptoms: ${sym.join('; ') || 'subtle, sensor-only'}. Confirming tests: ${tst.join('; ')}. Corrective action: procedure ${f.proc}.` });
  }
  for (const t of TESTS) {
    const fs = Object.entries(t.lik).filter(([, v]) => v >= 0.5).map(([k]) => FAULTS.find(f => f.id === k)?.name).filter(Boolean);
    add({ kind: 'test', test: t.id, comp: t.comp, title: `Test · ${t.name}`, ref: `TM TST ${t.id}`, text: `${t.name}: takes about ${t.mins} minutes using ${t.tool}. Positive result: ${t.pos}. Negative: ${t.neg}. Discriminates: ${fs.join(', ')}.` });
  }
  for (const p of PROCEDURES) {
    add({ kind: 'procedure', proc: p.id, comp: p.comp, title: p.title, ref: p.id, text: `${p.summary} Duration about ${p.mins} min, level ${p.level}. Tools: ${p.tools.join(', ')}. ${p.steps.length} steps: ${p.steps.map((s, i) => `(${i + 1}) ${s.t}`).join(' ')}` });
    p.steps.forEach((s, i) => add({ kind: 'step', proc: p.id, step: i, comp: p.comp, part: s.part, title: `${p.title} — step ${i + 1}`, ref: `${p.id} §${i + 1}`,
      text: `${ACT_VERB[s.act] || ''}: ${s.t}${s.spec ? ` Specification: ${s.spec}.` : ''}${s.tool ? ` Tool: ${s.tool}.` : ''}${s.warn ? ` WARNING: ${s.warn}` : ''}${s.caution ? ` CAUTION: ${s.caution}` : ''}${s.note ? ` NOTE: ${s.note}` : ''}` }));
  }
  add({ kind: 'ai', title: 'How the predictive-maintenance AI works', ref: 'ML-1 §1', text: 'Telemetry from 16 health sensors is first normalised against a learned baseline (polynomial regression on rpm, load and ambient temperature), so residuals show degradation rather than driving conditions. A Mahalanobis anomaly detector flags unusual residual patterns (99th percentile threshold). A neural-network classifier (MLP 32-64-32-10) identifies which of nine fault modes is developing. An ensemble of five neural networks predicts remaining useful life (RUL) with a calibrated 90% band. Gradient-times-input attribution explains which sensors drove the prediction.' });
  add({ kind: 'ai', title: 'How AI diagnostics chooses the next test', ref: 'ML-1 §5', text: 'Diagnosis uses a Bayesian network under a single-fault assumption: prior fault frequencies are multiplied by symptom and test likelihoods, fused with the machine-learning classifier output as soft evidence. The next-best test maximises expected information gain (entropy reduction in bits) per minute of technician time. Free-text complaints are parsed into symptoms with negation handling.' });
  add({ kind: 'ai', title: 'Readiness categories FMC / PMC / NMC', ref: 'TM 9-RATHA-20 §2', text: 'FMC fully mission capable: all components healthy. PMC partially mission capable: a component health index below 0.75 or an active anomaly alarm. NMC not mission capable: health index below 0.3 or predicted remaining useful life under 40 hours.' });
  add({ kind: 'ai', title: 'Training & mastery tracking', ref: 'TC 9-RATHA §3', text: 'Each procedure trains a skill. Practice and assessment answers update Bayesian Knowledge Tracing (pInit 0.15, learn 0.18, slip 0.10, guess 0.20). A skill is mastered at 95% probability; mastering a skill awards a certificate. The academy recommends the next task with the lowest mastery.' });
  return P;
}

export const PASSAGES = build();

// ---- BM25 ----
const K1 = 1.4, B = 0.72;
const docs = PASSAGES.map(p => { const tk = tokens(p.title + ' ' + p.title + ' ' + p.text); const tf = new Map(); tk.forEach(t => tf.set(t, (tf.get(t) || 0) + 1)); return { len: tk.length, tf }; });
const avgdl = docs.reduce((a, d) => a + d.len, 0) / docs.length;
const df = new Map();
docs.forEach(d => d.tf.forEach((_, t) => df.set(t, (df.get(t) || 0) + 1)));
const idf = t => { const n = df.get(t) || 0; return Math.log(1 + (docs.length - n + 0.5) / (n + 0.5)); };

export function search(q, k = 6) {
  const qt = [...new Set(tokens(q))];
  if (!qt.length) return [];
  return docs.map((d, i) => {
    let s = 0;
    for (const t of qt) { const f = d.tf.get(t); if (!f) continue; s += idf(t) * (f * (K1 + 1)) / (f + K1 * (1 - B + B * d.len / avgdl)); }
    return { i, s, p: PASSAGES[i] };
  }).filter(r => r.s > 0).sort((a, b) => b.s - a.s).slice(0, k);
}
