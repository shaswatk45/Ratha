// RATHA — predictive-maintenance inference engine.
// Loads the trained model bundle (public/models/pdm.json) and turns a window of raw
// telemetry into: anomaly score + per-sensor contributions, fault-class probabilities,
// remaining-useful-life with an uncertainty band, component health and readiness.
import { COMPONENTS, FAULTS, FAULT_IDS, HEALTH_SENSORS, SENSOR_BY_ID, SIM } from './catalog.js';
import { windowFeatures } from './features.js';
import { forward, softmax, netFromJSON } from './nn.js';

export class PdMEngine {
  constructor(bundle) {
    this.bundle = bundle;
    this.clf = netFromJSON(bundle.classifier);
    this.rulNets = bundle.rul.nets.map(netFromJSON);
    this.mu = Float64Array.from(bundle.scaler.mean);
    this.sd = Float64Array.from(bundle.scaler.std);
    this.aMean = Float64Array.from(bundle.anomaly.mean);
    this.aInv = bundle.anomaly.invCov.map(r => Float64Array.from(r));
  }

  scale(x) {
    const xs = new Float64Array(x.length);
    for (let i = 0; i < x.length; i++) xs[i] = (x[i] - this.mu[i]) / this.sd[i];
    return xs;
  }

  anomaly(meanZ) {
    const n = meanZ.length, diff = new Float64Array(n), Sd = new Float64Array(n);
    for (let i = 0; i < n; i++) diff[i] = meanZ[i] - this.aMean[i];
    for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < n; j++) s += this.aInv[i][j] * diff[j]; Sd[i] = s; }
    let d2 = 0;
    const contrib = {};
    HEALTH_SENSORS.forEach((s, i) => { const c = diff[i] * Sd[i]; d2 += c; contrib[s] = c; });
    const thr = this.bundle.anomaly.thr;
    return { d2, thr, score: d2 / thr, alarm: d2 > thr, contrib };
  }

  classify(xs) { return softmax(forward(this.clf, xs)); }

  rul(xs) {
    const { yScale, sigmaScale, sigmaFloor } = this.bundle.rul;
    const preds = this.rulNets.map(n => Math.max(0, forward(n, xs)[0] * yScale));
    const mean = preds.reduce((a, b) => a + b, 0) / preds.length;
    const sdE = Math.sqrt(preds.reduce((a, b) => a + (b - mean) ** 2, 0) / preds.length);
    const sigma = Math.sqrt((sigmaScale * sdE) ** 2 + sigmaFloor ** 2);
    const m = Math.min(SIM.RUL_CAP, mean);
    return { mean: m, sigma, lo: Math.max(0, m - 1.645 * sigma), hi: Math.min(SIM.RUL_CAP * 1.2, m + 1.645 * sigma), members: preds };
  }

  /** Gradient × input attribution of class `k` (finite differences on the scaled input). */
  explain(xs, k) {
    const base = forward(this.clf, xs)[k];
    const h = 1e-3, attr = new Float64Array(xs.length);
    for (let i = 0; i < xs.length; i++) {
      const xp = Float64Array.from(xs); xp[i] += h;
      attr[i] = ((forward(this.clf, xp)[k] - base) / h) * xs[i];
    }
    const S = HEALTH_SENSORS.length, bySensor = {};
    HEALTH_SENSORS.forEach((s, i) => { bySensor[s] = { mean: attr[i], trend: attr[S + i], total: attr[i] + attr[S + i] }; });
    return bySensor;
  }

  /** Full assessment of a telemetry window (array of raw samples, oldest first). */
  assess(win, { withExplain = false } = {}) {
    const { x, meanZ } = windowFeatures(win, this.bundle.baseline);
    const xs = this.scale(x);
    const anomaly = this.anomaly(meanZ);
    const probs = this.classify(xs);
    let top = 0;
    probs.forEach((p, i) => { if (p > probs[top]) top = i; });
    const topFault = FAULTS[top];
    const faulty = top !== 0 && probs[top] > 0.4;
    const rul = faulty ? this.rul(xs) : null;

    // Component health ∈ [0,1].
    const health = {};
    for (const c of COMPONENTS) {
      let h = 1;
      FAULTS.forEach((f, i) => {
        if (f.comp !== c.id) return;
        const sev = i === top && rul ? Math.min(1, Math.max(0.25, 1 - rul.mean / SIM.RUL_CAP)) : 0.45;
        h = Math.min(h, 1 - probs[i] * sev);
      });
      // physical alarm evidence from the anomaly detector
      let a = 0;
      for (const s of HEALTH_SENSORS) if (SENSOR_BY_ID[s].comp === c.id) a += Math.max(0, anomaly.contrib[s]);
      if (anomaly.alarm) h = Math.min(h, 1 / (1 + a / (anomaly.thr * 6)));   // graded: 6× thr → 0.5, 60× → 0.09
      health[c.id] = Math.max(0, Math.min(1, h));
    }
    const hi = Math.min(...Object.values(health));
    let status = 'FMC';
    if (hi < 0.3 || (rul && rul.mean < 40)) status = 'NMC';
    else if (hi < 0.75 || anomaly.alarm) status = 'PMC';

    const out = {
      probs: Object.fromEntries(FAULT_IDS.map((id, i) => [id, probs[i]])),
      top: topFault.id, topProb: probs[top], faulty, rul, anomaly, health, hi, status,
      meanZ: Object.fromEntries(HEALTH_SENSORS.map((s, i) => [s, meanZ[i]])),
    };
    if (withExplain) out.explain = this.explain(xs, top);
    return out;
  }
}

export async function loadEngine(url = '/models/pdm.json') {
  const r = await fetch(url);
  if (!r.ok) throw new Error('model bundle not found: ' + url);
  return new PdMEngine(await r.json());
}
