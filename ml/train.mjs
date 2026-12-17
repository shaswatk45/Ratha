// RATHA — ML training & evaluation pipeline.   Run:  npm run train
// simulate run-to-failure fleet → fit condition baselines → windows/features →
// anomaly model → fault classifier → RUL ensemble → calibrate → evaluate → export.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FAULT_IDS, HEALTH_SENSORS, SIM } from '../shared/catalog.js';
import { fitBaseline, invertMatrix, FEATURE_NAMES } from '../shared/features.js';
import { createMLP, train, forward, softmax, netToJSON } from '../shared/nn.js';
import { simulateCorpus, splitUnits, healthySamples, buildWindows } from '../shared/dataset.js';
import { makeRng } from '../shared/sim.js';
import { PdMEngine } from '../shared/pdm.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const QUICK = process.argv.includes('--quick');
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s]`, ...a);

// ---------- 1. corpus ----------
log('Simulating run-to-failure corpus…');
const units = simulateCorpus({ unitsPerFault: QUICK ? 20 : 60, nomUnits: QUICK ? 40 : 140 });
const split = splitUnits(units);
log(`units: ${units.length}  (train ${split.train.length} · val ${split.val.length} · test ${split.test.length})`);

// ---------- 2. baseline (operating-condition normalisation) ----------
const healthy = healthySamples(split.train);
const baseline = fitBaseline(healthy);
log(`baseline fitted on ${healthy.length} healthy samples`);

// ---------- 3. windows ----------
const W = { train: buildWindows(split.train, baseline), val: buildWindows(split.val, baseline), test: buildWindows(split.test, baseline, { stride: 4 }) };
log(`windows: train ${W.train.length} · val ${W.val.length} · test ${W.test.length}`);

// scaler
const NF = FEATURE_NAMES.length;
const mu = new Float64Array(NF), sd = new Float64Array(NF);
for (const r of W.train) for (let i = 0; i < NF; i++) mu[i] += r.x[i];
for (let i = 0; i < NF; i++) mu[i] /= W.train.length;
for (const r of W.train) for (let i = 0; i < NF; i++) sd[i] += (r.x[i] - mu[i]) ** 2;
for (let i = 0; i < NF; i++) sd[i] = Math.sqrt(sd[i] / W.train.length) || 1;
const scale = x => { const o = new Float64Array(NF); for (let i = 0; i < NF; i++) o[i] = (x[i] - mu[i]) / sd[i]; return o; };
for (const set of Object.values(W)) for (const r of set) r.xs = scale(r.x);

// ---------- 4. anomaly model (Mahalanobis on residual means) ----------
const S = HEALTH_SENSORS.length;
const healthyW = W.train.filter(r => r.fault === 'NOM' || r.d === 0);
const aMean = new Array(S).fill(0);
for (const r of healthyW) for (let i = 0; i < S; i++) aMean[i] += r.meanZ[i];
for (let i = 0; i < S; i++) aMean[i] /= healthyW.length;
const cov = Array.from({ length: S }, () => new Array(S).fill(0));
for (const r of healthyW) for (let i = 0; i < S; i++) for (let j = 0; j < S; j++) cov[i][j] += (r.meanZ[i] - aMean[i]) * (r.meanZ[j] - aMean[j]);
for (let i = 0; i < S; i++) for (let j = 0; j < S; j++) cov[i][j] = cov[i][j] / (healthyW.length - 1) + (i === j ? 1e-3 : 0);
const invCov = invertMatrix(cov);
const maha = m => { let s = 0; for (let i = 0; i < S; i++) { let t = 0; for (let j = 0; j < S; j++) t += invCov[i][j] * (m[j] - aMean[j]); s += (m[i] - aMean[i]) * t; } return s; };
const hD2 = healthyW.map(r => maha(r.meanZ)).sort((a, b) => a - b);
const thr = hD2[Math.floor(hD2.length * 0.99)];
log(`anomaly threshold D² = ${thr.toFixed(2)} (99th pct of ${healthyW.length} healthy windows)`);

// ---------- 5. fault classifier ----------
const clfTrain = W.train.filter(r => !r.ambiguous), clfVal = W.val.filter(r => !r.ambiguous);
const counts = new Array(FAULT_IDS.length).fill(0);
clfTrain.forEach(r => counts[r.label]++);
const classWeights = counts.map(c => (clfTrain.length / (FAULT_IDS.length * Math.max(1, c))) ** 0.5);
const clf = createMLP([NF, 64, 32, FAULT_IDS.length], { seed: 42 });
log('training fault classifier', clf.sizes.join('→'));
const clfHist = train(clf, clfTrain.map(r => r.xs), clfTrain.map(r => r.label), {
  epochs: QUICK ? 8 : 28, lr: 2e-3, batch: 128, l2: 2e-4, loss: 'xent', classWeights,
  valX: clfVal.map(r => r.xs), valY: clfVal.map(r => r.label),
  onEpoch: e => { if (e.epoch % 4 === 0 || e.epoch === 1) log(`  epoch ${e.epoch}  loss ${e.loss.toFixed(4)}  val ${e.val.toFixed(4)}`); },
});

// ---------- 6. RUL ensemble ----------
const rulRows = set => set.filter(r => r.fault !== 'NOM' && r.d >= SIM.DETECT_D);
const rTrain = rulRows(W.train), rVal = rulRows(W.val);
const yScale = SIM.RUL_CAP;
const rulNets = [], rulHist = [];
const NENS = 5;
for (let m = 0; m < NENS; m++) {
  const rng = makeRng(100 + m);
  const boot = Array.from({ length: rTrain.length }, () => rTrain[Math.floor(rng() * rTrain.length)]);
  const net = createMLP([NF, 48, 24, 1], { seed: 300 + m });
  log(`training RUL member ${m + 1}/${NENS}`);
  const h = train(net, boot.map(r => r.xs), boot.map(r => r.rul / yScale), {
    epochs: QUICK ? 6 : 22, lr: 2e-3, batch: 128, l2: 1e-4, loss: 'mse', seed: 500 + m,
    valX: rVal.map(r => r.xs), valY: rVal.map(r => r.rul / yScale),
  });
  rulNets.push(net); rulHist.push(h);
}
const ensPredict = xs => {
  const p = rulNets.map(n => Math.max(0, forward(n, xs)[0] * yScale));
  const m = p.reduce((a, b) => a + b, 0) / p.length;
  return { mean: m, sdE: Math.sqrt(p.reduce((a, b) => a + (b - m) ** 2, 0) / p.length) };
};
// calibrate: choose sigmaScale so that ~90% of val truths fall inside mean ± 1.645σ
const sigmaFloor = 6;
const valP = rVal.map(r => ({ ...ensPredict(r.xs), y: r.rul }));
let sigmaScale = 1;
for (let k = 0.5; k <= 12; k += 0.25) {
  const cov90 = valP.filter(p => Math.abs(p.y - Math.min(SIM.RUL_CAP, p.mean)) <= 1.645 * Math.sqrt((k * p.sdE) ** 2 + sigmaFloor ** 2)).length / valP.length;
  sigmaScale = k;
  if (cov90 >= 0.9) break;
}
log(`RUL σ calibration: sigmaScale=${sigmaScale}, floor=${sigmaFloor} h`);

// ---------- 7. bundle ----------
const bundle = {
  version: 1, name: 'RATHA-PdM', trainedAt: new Date().toISOString(),
  classes: FAULT_IDS, features: FEATURE_NAMES, sensors: HEALTH_SENSORS,
  baseline, scaler: { mean: Array.from(mu, v => +v.toPrecision(6)), std: Array.from(sd, v => +v.toPrecision(6)) },
  classifier: netToJSON(clf),
  rul: { nets: rulNets.map(netToJSON), yScale, sigmaScale, sigmaFloor },
  anomaly: { mean: aMean.map(v => +v.toPrecision(6)), invCov: invCov.map(r => r.map(v => +v.toPrecision(6))), thr: +thr.toFixed(4) },
};
const engine = new PdMEngine(bundle);

// ---------- 8. evaluation on held-out units ----------
log('evaluating on held-out test units…');
const test = W.test;
const K = FAULT_IDS.length;
const conf = Array.from({ length: K }, () => new Array(K).fill(0));
let correct = 0, nEval = 0;
for (const r of test) {
  if (r.ambiguous) continue;
  const p = softmax(forward(clf, r.xs));
  let k = 0; p.forEach((v, i) => { if (v > p[k]) k = i; });
  r.pred = k; r.p = p;
  conf[r.label][k]++; nEval++; if (k === r.label) correct++;
}
const perClass = FAULT_IDS.map((id, k) => {
  const tp = conf[k][k], fn = conf[k].reduce((a, b) => a + b, 0) - tp, fp = conf.reduce((a, row) => a + row[k], 0) - tp;
  const precision = tp / Math.max(1, tp + fp), recall = tp / Math.max(1, tp + fn);
  return { id, precision, recall, f1: (2 * precision * recall) / Math.max(1e-9, precision + recall), support: tp + fn };
});
const macroF1 = perClass.reduce((a, c) => a + c.f1, 0) / K;

// RUL metrics
const rTest = rulRows(test).map(r => { const e = engine.rul(r.xs); return { y: r.rul, p: e.mean, lo: e.lo, hi: e.hi, unit: r.unit, t: r.t, fault: r.fault }; });
const err = rTest.map(r => r.p - r.y);
const rmse = Math.sqrt(err.reduce((a, e) => a + e * e, 0) / err.length);
const mae = err.reduce((a, e) => a + Math.abs(e), 0) / err.length;
const nasa = err.reduce((a, e) => a + (e < 0 ? Math.exp(-e / 13 / 10) - 1 : Math.exp(e / 10 / 10) - 1), 0) / err.length;
const coverage = rTest.filter(r => r.y >= r.lo && r.y <= r.hi).length / rTest.length;
const near = rTest.filter(r => r.y <= 100);
const rmseNear = Math.sqrt(near.reduce((a, r) => a + (r.p - r.y) ** 2, 0) / Math.max(1, near.length));

// anomaly metrics
const testHealthy = test.filter(r => r.fault === 'NOM' || r.d === 0);
const far = testHealthy.filter(r => maha(r.meanZ) > thr).length / testHealthy.length;
const deg30 = test.filter(r => r.fault !== 'NOM' && r.d >= 0.3);
const det30 = deg30.filter(r => maha(r.meanZ) > thr).length / Math.max(1, deg30.length);

// lead times per test unit: first sustained (3 consecutive) anomaly alarm / correct diagnosis
const byUnit = {};
for (const r of test) (byUnit[r.unit] ||= []).push(r);
const leads = { anomaly: [], diagnosis: [] };
for (const rows of Object.values(byUnit)) {
  if (rows[0].fault === 'NOM') continue;
  rows.sort((a, b) => a.t - b.t);
  let run = 0, runC = 0, gotA = false, gotC = false;
  for (const r of rows) {
    run = maha(r.meanZ) > thr ? run + 1 : 0;
    const p = softmax(forward(clf, r.xs));
    const k = p.indexOf(Math.max(...p));
    runC = k === FAULT_IDS.indexOf(r.fault) && p[k] > 0.6 ? runC + 1 : 0;
    if (!gotA && run >= 3) { leads.anomaly.push(r.failT - r.t); gotA = true; }
    if (!gotC && runC >= 3) { leads.diagnosis.push(r.failT - r.t); gotC = true; }
  }
}
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };

// permutation importance (per sensor, permuting mean+trend together)
const rngP = makeRng(99);
const evalSub = test.filter(r => !r.ambiguous).filter(() => rngP() < 0.5);
const accOf = rows => rows.filter(r => { const p = softmax(forward(clf, r.xs2 || r.xs)); return p.indexOf(Math.max(...p)) === r.label; }).length / rows.length;
const baseAcc = accOf(evalSub);
const importance = HEALTH_SENSORS.map((s, si) => {
  const perm = evalSub.map(r => r.xs).sort(() => rngP() - 0.5);
  evalSub.forEach((r, n) => { const x2 = Float64Array.from(r.xs); x2[si] = perm[n][si]; x2[S + si] = perm[n][S + si]; r.xs2 = x2; });
  const a = accOf(evalSub);
  evalSub.forEach(r => delete r.xs2);
  return { sensor: s, drop: +(baseAcc - a).toFixed(4) };
}).sort((a, b) => b.drop - a.drop);

// RUL traces for three test units (for the Model Lab chart)
const traceUnits = [...new Set(rTest.map(r => r.unit))].filter((_, i) => i % 7 === 0).slice(0, 6);
const traces = traceUnits.map(u => ({ unit: u, fault: rTest.find(r => r.unit === u).fault, points: rTest.filter(r => r.unit === u).map(r => ({ y: +r.y.toFixed(1), p: +r.p.toFixed(1), lo: +r.lo.toFixed(1), hi: +r.hi.toFixed(1) })) }));
// anomaly score distributions
const hist = (vals, edges) => edges.slice(0, -1).map((e, i) => vals.filter(v => v >= e && v < edges[i + 1]).length);
const edges = [0, 5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200, 400, 1e9];
const scatter = rTest.filter((_, i) => i % Math.max(1, Math.floor(rTest.length / 600)) === 0).map(r => [+r.y.toFixed(1), +r.p.toFixed(1)]);

const metrics = {
  trainedAt: bundle.trainedAt, quick: QUICK, seconds: +((Date.now() - t0) / 1000).toFixed(1),
  data: { units: units.length, trainUnits: split.train.length, valUnits: split.val.length, testUnits: split.test.length, trainWindows: W.train.length, testWindows: test.length, healthyBaselineSamples: healthy.length, features: NF, sensors: S, windowHours: SIM.WINDOW * SIM.DT_HOURS },
  classifier: { arch: clf.sizes, accuracy: correct / nEval, macroF1, perClass, confusion: conf, history: clfHist.map(h => ({ e: h.epoch, loss: +h.loss.toFixed(4), val: +h.val.toFixed(4) })), importance, baseAccuracy: baseAcc },
  rul: { arch: [NF, 48, 24, 1], members: NENS, rmse, mae, rmseNear100: rmseNear, nasaScore: nasa, coverage90: coverage, sigmaScale, sigmaFloor, n: rTest.length, traces, scatter, history: rulHist.map(h => h.map(x => +x.loss.toFixed(5))) },
  anomaly: { threshold: thr, falseAlarmRate: far, detectionRateAtD30: det30, medianLeadHours: median(leads.anomaly), healthyHist: hist(testHealthy.map(r => maha(r.meanZ)), edges), faultyHist: hist(deg30.map(r => maha(r.meanZ)), edges), edges: edges.slice(0, -1) },
  leadTime: { anomalyMedianH: median(leads.anomaly), diagnosisMedianH: median(leads.diagnosis), unitsDetected: leads.anomaly.length, unitsDiagnosed: leads.diagnosis.length, faultUnits: Object.values(byUnit).filter(r => r[0].fault !== 'NOM').length },
};
bundle.metrics = { accuracy: metrics.classifier.accuracy, macroF1, rulRmse: rmse, coverage90: coverage, falseAlarmRate: far };

fs.mkdirSync(path.join(ROOT, 'public/models'), { recursive: true });
fs.mkdirSync(path.join(ROOT, 'ml/reports'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'public/models/pdm.json'), JSON.stringify(bundle));
fs.writeFileSync(path.join(ROOT, 'public/models/metrics.json'), JSON.stringify(metrics));
fs.writeFileSync(path.join(ROOT, 'ml/reports/metrics.json'), JSON.stringify(metrics, null, 2));

const pct = v => (100 * v).toFixed(1) + '%';
log('──────────────── RESULTS (held-out units) ────────────────');
log(`Fault classifier  accuracy ${pct(metrics.classifier.accuracy)}   macro-F1 ${pct(macroF1)}`);
perClass.forEach(c => log(`   ${c.id.padEnd(6)} P ${pct(c.precision).padStart(6)}  R ${pct(c.recall).padStart(6)}  F1 ${pct(c.f1).padStart(6)}  n=${c.support}`));
log(`RUL ensemble      RMSE ${rmse.toFixed(1)} h   MAE ${mae.toFixed(1)} h   RMSE(≤100h) ${rmseNear.toFixed(1)} h   90%-band coverage ${pct(coverage)}`);
log(`Anomaly detector  false-alarm ${pct(far)}   detection@d≥0.3 ${pct(det30)}   median lead ${median(leads.anomaly)} h`);
log(`Diagnosis lead    median ${median(leads.diagnosis)} h before failure (${leads.diagnosis.length}/${metrics.leadTime.faultUnits} units)`);
log(`Top sensors       ${importance.slice(0, 5).map(i => i.sensor).join(', ')}`);
log(`bundle → public/models/pdm.json (${(fs.statSync(path.join(ROOT, 'public/models/pdm.json')).size / 1024).toFixed(0)} KB)`);
