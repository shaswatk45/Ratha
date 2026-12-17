// RATHA — in-browser retraining worker: simulate a corpus, fit the healthy baseline,
// build feature windows, train an MLP fault classifier and evaluate it on held-out units.
import { FAULT_IDS } from '../../shared/catalog.js';
import { fitBaseline, FEATURE_NAMES } from '../../shared/features.js';
import { createMLP, train, forward } from '../../shared/nn.js';
import { simulateCorpus, splitUnits, healthySamples, buildWindows } from '../../shared/dataset.js';

self.onmessage = ({ data: P }) => {
  const t0 = performance.now();
  const post = (type, extra) => self.postMessage({ type, t: (performance.now() - t0) / 1000, ...extra });
  try {
    post('stage', { stage: 'Simulating run-to-failure corpus', p: 0 });
    const units = simulateCorpus({ unitsPerFault: P.upf, nomUnits: P.nom, seed: P.seed, onProgress: p => post('stage', { stage: 'Simulating run-to-failure corpus', p }) });
    const split = splitUnits(units, { seed: P.seed });
    post('stage', { stage: 'Fitting healthy physics baseline', p: 1 });
    const baseline = fitBaseline(healthySamples(split.train));
    post('stage', { stage: 'Building feature windows', p: 1 });
    const W = { train: buildWindows(split.train, baseline, { stride: P.stride }), val: buildWindows(split.val, baseline, { stride: P.stride }), test: buildWindows(split.test, baseline, { stride: P.stride }) };
    const NF = FEATURE_NAMES.length, mu = new Float64Array(NF), sd = new Float64Array(NF);
    for (const r of W.train) for (let i = 0; i < NF; i++) mu[i] += r.x[i];
    for (let i = 0; i < NF; i++) mu[i] /= W.train.length;
    for (const r of W.train) for (let i = 0; i < NF; i++) sd[i] += (r.x[i] - mu[i]) ** 2;
    for (let i = 0; i < NF; i++) sd[i] = Math.sqrt(sd[i] / W.train.length) || 1;
    for (const set of Object.values(W)) for (const r of set) { r.xs = new Float64Array(NF); for (let i = 0; i < NF; i++) r.xs[i] = (r.x[i] - mu[i]) / sd[i]; }
    const tr = W.train.filter(r => !r.ambiguous), va = W.val.filter(r => !r.ambiguous), te = W.test.filter(r => !r.ambiguous);
    const K = FAULT_IDS.length, counts = new Array(K).fill(0);
    tr.forEach(r => counts[r.label]++);
    const classWeights = counts.map(c => (tr.length / (K * Math.max(1, c))) ** 0.5);
    post('data', { units: units.length, train: tr.length, val: va.length, test: te.length, arch: [NF, P.h1, P.h2, K] });
    post('stage', { stage: 'Training classifier', p: 0 });
    const net = createMLP([NF, P.h1, P.h2, K], { seed: P.seed });
    train(net, tr.map(r => r.xs), tr.map(r => r.label), {
      epochs: P.epochs, lr: P.lr, batch: 128, l2: 2e-4, loss: 'xent', classWeights, seed: P.seed,
      valX: va.map(r => r.xs), valY: va.map(r => r.label),
      onEpoch: e => post('epoch', { ...e, p: e.epoch / P.epochs }),
    });
    post('stage', { stage: 'Evaluating on held-out units', p: 1 });
    const conf = Array.from({ length: K }, () => new Array(K).fill(0));
    let ok = 0;
    for (const r of te) { const o = forward(net, r.xs); let b = 0; for (let k = 1; k < K; k++) if (o[k] > o[b]) b = k; conf[r.label][b]++; if (b === r.label) ok++; }
    const f1 = FAULT_IDS.map((_, k) => { const tp = conf[k][k], fp = conf.reduce((s, row, i) => s + (i !== k ? row[k] : 0), 0), fn = conf[k].reduce((s, v, j) => s + (j !== k ? v : 0), 0); const p = tp / (tp + fp || 1), r = tp / (tp + fn || 1); return p + r ? (2 * p * r) / (p + r) : 0; });
    post('done', { accuracy: ok / te.length, macroF1: f1.reduce((a, b) => a + b, 0) / K, f1, confusion: conf });
  } catch (e) {
    post('error', { message: e.message, stack: e.stack });
  }
};
