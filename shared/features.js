// RATHA — feature engineering.
// 1) Operating-condition normalisation: each health sensor gets a learned polynomial
//    baseline f(rpm, load, ambient); we work on standardised residuals z = (x - f)/σ.
// 2) Window features: mean residual and residual trend (slope) over the last W samples.
import { HEALTH_SENSORS, SIM } from './catalog.js';

export const BASIS_NAMES = ['1', 'r', 'L', 'A', 'L²', 'r²', 'L·r'];
export function basis(c) {
  const r = c.rpm / 2200, L = c.load, A = c.amb / 40;
  return [1, r, L, A, L * L, r * r, L * r];
}

export const FEATURE_NAMES = [
  ...HEALTH_SENSORS.map(s => `${s}:mean`),
  ...HEALTH_SENSORS.map(s => `${s}:trend`),
];
export const N_FEATURES = FEATURE_NAMES.length;

// Solve (XᵀX + λI) w = Xᵀy with Gauss-Jordan (small systems only).
export function solveLinear(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const piv = M[c][c] || 1e-12;
    for (let k = c; k <= n; k++) M[c][k] /= piv;
    for (let r = 0; r < n; r++) if (r !== c) {
      const f = M[r][c];
      if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map(row => row[n]);
}

export function invertMatrix(A) {
  const n = A.length;
  const M = A.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const piv = M[c][c] || 1e-12;
    for (let k = 0; k < 2 * n; k++) M[c][k] /= piv;
    for (let r = 0; r < n; r++) if (r !== c) {
      const f = M[r][c];
      if (f) for (let k = 0; k < 2 * n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map(row => row.slice(n));
}

/** Fit per-sensor baselines on healthy samples (array of sensor objects). */
export function fitBaseline(samples, lambda = 1e-3) {
  const K = BASIS_NAMES.length;
  const coef = {}, sd = {};
  const Phi = samples.map(basis);
  const XtX = Array.from({ length: K }, () => new Array(K).fill(0));
  for (const ph of Phi) for (let i = 0; i < K; i++) for (let j = 0; j < K; j++) XtX[i][j] += ph[i] * ph[j];
  for (let i = 0; i < K; i++) XtX[i][i] += lambda * samples.length;
  for (const s of HEALTH_SENSORS) {
    const Xty = new Array(K).fill(0);
    samples.forEach((smp, n) => { for (let i = 0; i < K; i++) Xty[i] += Phi[n][i] * smp[s]; });
    const w = solveLinear(XtX, Xty);
    let ss = 0;
    samples.forEach((smp, n) => { const e = smp[s] - dot(w, Phi[n]); ss += e * e; });
    coef[s] = w.map(v => +v.toFixed(6));
    sd[s] = +Math.sqrt(ss / Math.max(1, samples.length - K)).toFixed(6);
  }
  return { basis: BASIS_NAMES, coef, sd };
}

function dot(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }

export function expected(sample, baseline) {
  const ph = basis(sample);
  const out = {};
  for (const s of HEALTH_SENSORS) out[s] = dot(baseline.coef[s], ph);
  return out;
}

export function residualZ(sample, baseline) {
  const ph = basis(sample);
  const z = new Float64Array(HEALTH_SENSORS.length);
  HEALTH_SENSORS.forEach((s, i) => { z[i] = (sample[s] - dot(baseline.coef[s], ph)) / baseline.sd[s]; });
  return z;
}

/** Features of a window of samples (oldest first). Returns { x, meanZ }. */
export function windowFeatures(win, baseline) {
  const S = HEALTH_SENSORS.length, n = win.length;
  const Z = win.map(s => residualZ(s, baseline));
  const meanZ = new Float64Array(S), slope = new Float64Array(S);
  const tMean = (n - 1) / 2;
  let tVar = 0;
  for (let k = 0; k < n; k++) tVar += (k - tMean) ** 2;
  for (let i = 0; i < S; i++) {
    let m = 0;
    for (let k = 0; k < n; k++) m += Z[k][i];
    m /= n; meanZ[i] = m;
    let cov = 0;
    for (let k = 0; k < n; k++) cov += (k - tMean) * (Z[k][i] - m);
    // trend in z per 10 engine-hours
    slope[i] = tVar ? (cov / tVar) * (10 / SIM.DT_HOURS) : 0;
  }
  const x = new Float64Array(2 * S);
  x.set(meanZ, 0); x.set(slope, S);
  return { x, meanZ, Z };
}
