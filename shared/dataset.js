// RATHA — training-corpus builder (run-to-failure simulations → labelled feature windows).
// Shared by ml/train.mjs (Node) and the Model Lab retraining worker (browser).
import { FAULT_IDS, SIM } from './catalog.js';
import { simulateUnit, makeRng } from './sim.js';
import { windowFeatures } from './features.js';

export function simulateCorpus({ unitsPerFault = 60, nomUnits = 140, seed = 2026, onProgress } = {}) {
  const units = [];
  let k = 0;
  const total = nomUnits + unitsPerFault * (FAULT_IDS.length - 1);
  for (const f of FAULT_IDS) {
    const n = f === 'NOM' ? nomUnits : unitsPerFault;
    for (let i = 0; i < n; i++) {
      const u = simulateUnit({ fault: f, seed: seed * 1000 + k * 7919 + 13 });
      u.id = `${f}-${String(i).padStart(3, '0')}`;
      units.push(u);
      k++;
      if (onProgress && k % 40 === 0) onProgress(k / total);
    }
  }
  return units;
}

/** Split units into train/val/test, stratified by fault. */
export function splitUnits(units, { val = 0.1, test = 0.25, seed = 11 } = {}) {
  const rng = makeRng(seed);
  const out = { train: [], val: [], test: [] };
  for (const f of FAULT_IDS) {
    const g = units.filter(u => u.fault === f);
    for (let i = g.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [g[i], g[j]] = [g[j], g[i]]; }
    const nT = Math.round(g.length * test), nV = Math.round(g.length * val);
    out.test.push(...g.slice(0, nT));
    out.val.push(...g.slice(nT, nT + nV));
    out.train.push(...g.slice(nT + nV));
  }
  return out;
}

/** All healthy raw samples (for baseline fitting). */
export function healthySamples(units, maxPerUnit = 120) {
  const out = [];
  for (const u of units) {
    const h = u.samples.filter(s => s.d === 0);
    const step = Math.max(1, Math.floor(h.length / maxPerUnit));
    for (let i = 0; i < h.length; i += step) out.push(h[i].sensors);
  }
  return out;
}

/**
 * Build feature windows. Label rule: d ≥ DETECT_D → fault class; d ≤ 0.03 → NOM;
 * in-between windows are flagged ambiguous (excluded from training, kept for evaluation).
 */
export function buildWindows(units, baseline, { stride = 6 } = {}) {
  const W = SIM.WINDOW, rows = [];
  for (const u of units) {
    const S = u.samples;
    for (let e = W - 1; e < S.length; e += stride) {
      const win = [];
      for (let k = e - W + 1; k <= e; k++) win.push(S[k].sensors);
      const { x, meanZ } = windowFeatures(win, baseline);
      const d = S[e].d, t = S[e].t;
      let label = 0, ambiguous = false;
      if (u.fault !== 'NOM') {
        if (d >= SIM.DETECT_D) label = FAULT_IDS.indexOf(u.fault);
        else if (d > 0.03) ambiguous = true;
      }
      const rul = u.failT != null ? Math.min(SIM.RUL_CAP, u.failT - t) : null;
      rows.push({ unit: u.id, fault: u.fault, t, d, x, meanZ, label, ambiguous, rul, failT: u.failT });
    }
  }
  return rows;
}
