// RATHA — Bayesian diagnostic reasoner with value-of-information test selection.
// Single-fault assumption (standard in decision-theoretic troubleshooting):
//   P(f | E) ∝ P(f) · Π_e P(e | f) · L_ml(f)^w
// where L_ml is optional soft evidence from the data-driven fault classifier.
// The next-best test maximises expected entropy reduction (bits), optionally per minute.
import { PRIORS, SYMPTOMS, TESTS, LEAK, SYMPTOM_BY_ID, TEST_BY_ID } from './knowledge.js';

export const DX_FAULTS = Object.keys(PRIORS);

const likOf = (obs, f) => (obs.lik[f] ?? LEAK);

export function entropy(p) {
  let h = 0;
  for (const v of Object.values(p)) if (v > 1e-12) h -= v * Math.log2(v);
  return h;
}

export class Diagnoser {
  constructor({ priors = PRIORS, ml = null, mlWeight = 0.8 } = {}) {
    this.priors = { ...priors };
    this.ml = ml;               // { FAULT_ID: prob } from the classifier (NOM ignored)
    this.mlWeight = mlWeight;
    this.evidence = new Map();  // id -> true | false   (symptoms and tests share one map)
    this.trace = [];
  }

  setML(ml) { this.ml = ml; }

  observe(id, value, note) {
    if (value === null || value === undefined) this.evidence.delete(id);
    else this.evidence.set(id, !!value);
    this.trace.push({ id, value, note, at: Date.now(), post: this.posterior() });
  }

  get(id) { return this.evidence.get(id); }

  _post(evidence, { useML = true, useKB = true } = {}) {
    const out = {};
    let Z = 0;
    for (const f of DX_FAULTS) {
      let p = this.priors[f];
      if (useKB) for (const [id, v] of evidence) {
        const o = SYMPTOM_BY_ID[id] || TEST_BY_ID[id];
        if (!o) continue;
        const l = likOf(o, f);
        p *= v ? l : 1 - l;
      }
      if (useML && this.ml) {
        const s = DX_FAULTS.reduce((a, g) => a + (this.ml[g] || 0), 0) || 1;
        p *= Math.pow((this.ml[f] || 0) / s + 0.02, this.mlWeight);
      }
      out[f] = p; Z += p;
    }
    for (const f of DX_FAULTS) out[f] /= Z || 1;
    return out;
  }

  posterior(opts) { return this._post(this.evidence, opts); }

  /** Knowledge-only, ML-only and fused posteriors (for the explainability panel). */
  views() {
    return {
      kb: this._post(this.evidence, { useML: false }),
      ml: this.ml ? this._post(new Map(), { useKB: false }) : null,
      fused: this._post(this.evidence),
    };
  }

  ranked() {
    const p = this.posterior();
    return DX_FAULTS.map(f => ({ id: f, p: p[f] })).sort((a, b) => b.p - a.p);
  }

  /** Expected information gain of a binary observation. */
  eig(id, post = this.posterior()) {
    const o = SYMPTOM_BY_ID[id] || TEST_BY_ID[id];
    const H0 = entropy(post);
    let pPos = 0;
    for (const f of DX_FAULTS) pPos += post[f] * likOf(o, f);
    const outcome = v => {
      const q = {};
      let Z = 0;
      for (const f of DX_FAULTS) { q[f] = post[f] * (v ? likOf(o, f) : 1 - likOf(o, f)); Z += q[f]; }
      for (const f of DX_FAULTS) q[f] /= Z || 1;
      return entropy(q);
    };
    const gain = H0 - (pPos * outcome(true) + (1 - pPos) * outcome(false));
    return { gain: Math.max(0, gain), pPos };
  }

  /** Rank remaining tests. by: 'efficiency' (bits/min) | 'information' (bits). */
  rankTests(by = 'efficiency') {
    const post = this.posterior();
    return TESTS.filter(t => !this.evidence.has(t.id)).map(t => {
      const { gain, pPos } = this.eig(t.id, post);
      return { test: t, gain, pPos, perMin: gain / t.mins };
    }).sort((a, b) => (by === 'information' ? b.gain - a.gain : b.perMin - a.perMin));
  }

  /** Which unanswered symptom question would help most (for the guided interview). */
  bestQuestion() {
    const post = this.posterior();
    return SYMPTOMS.filter(s => !this.evidence.has(s.id))
      .map(s => ({ symptom: s, ...this.eig(s.id, post) }))
      .sort((a, b) => b.gain - a.gain)[0] || null;
  }

  confidence() { const r = this.ranked(); return { top: r[0], margin: r[0].p - r[1].p, entropy: entropy(this.posterior()) }; }

  usedMinutes() {
    let m = 0;
    for (const id of this.evidence.keys()) if (TEST_BY_ID[id]) m += TEST_BY_ID[id].mins;
    return m;
  }
}

/** Simulate an oracle outcome for test `id` given the true fault (for training scenarios). */
export function oracle(id, trueFault, rng = Math.random) {
  const o = SYMPTOM_BY_ID[id] || TEST_BY_ID[id];
  return rng() < likOf(o, trueFault);
}

/**
 * Greedy AI-optimal troubleshooting path for a known true fault (expected-case, using
 * the most likely outcome under the truth). Used to score trainees.
 */
export function optimalPath(trueFault, symptomsPresent = [], { stopAt = 0.9, max = 8 } = {}) {
  const dx = new Diagnoser();
  symptomsPresent.forEach(s => dx.observe(s, true));
  const path = [];
  for (let i = 0; i < max; i++) {
    const c = dx.confidence();
    if (c.top.p >= stopAt) break;
    const next = dx.rankTests()[0];
    if (!next) break;
    const outcome = likOf(next.test, trueFault) >= 0.5;
    dx.observe(next.test.id, outcome);
    path.push({ id: next.test.id, outcome, mins: next.test.mins, p: dx.posterior()[trueFault] });
  }
  return { path, minutes: path.reduce((a, s) => a + s.mins, 0), final: dx.ranked()[0] };
}

// ---------- lightweight NLP: free text → symptom evidence ----------
const NEG = /\b(no|not|without|never|isn't|isnt|doesn't|doesnt|don't|dont|none|zero)\b/;
export function parseSymptoms(text) {
  const t = ' ' + text.toLowerCase().replace(/[^a-z0-9'\s,.;-]/g, ' ').replace(/\s+/g, ' ') + ' ';
  const found = [];
  for (const s of SYMPTOMS) {
    for (const w of s.words) {
      const i = t.indexOf(w);
      if (i < 0) continue;
      const before = t.slice(Math.max(0, i - 28), i);
      const clause = before.split(/[,.;]| but | and /).pop();
      found.push({ id: s.id, present: !NEG.test(clause), phrase: w });
      break;
    }
  }
  return found;
}
