// RATHA — tiny dependency-free neural-network runtime + trainer (MLP, ReLU, Adam).
// Runs identically in Node (training script, server inference) and the browser
// (Model Lab what-if + in-browser retraining inside a Web Worker).
import { makeRng } from './sim.js';

export function createMLP(sizes, { seed = 1 } = {}) {
  const rng = makeRng(seed);
  const W = [], b = [];
  for (let l = 0; l < sizes.length - 1; l++) {
    const nIn = sizes[l], nOut = sizes[l + 1];
    const w = new Float64Array(nIn * nOut);
    const sc = Math.sqrt(2 / nIn);
    for (let i = 0; i < w.length; i++) w[i] = rng.gauss() * sc;
    W.push(w); b.push(new Float64Array(nOut));
  }
  return { sizes: [...sizes], W, b };
}

/** Forward pass. Hidden layers ReLU, linear output. Optionally fills `acts`. */
export function forward(net, x, acts) {
  let a = x;
  if (acts) acts[0] = x;
  const L = net.sizes.length - 1;
  for (let l = 0; l < L; l++) {
    const nIn = net.sizes[l], nOut = net.sizes[l + 1], w = net.W[l], bb = net.b[l];
    const z = new Float64Array(nOut);
    for (let o = 0; o < nOut; o++) {
      let s = bb[o];
      const off = o * nIn;
      for (let i = 0; i < nIn; i++) s += w[off + i] * a[i];
      z[o] = l < L - 1 ? (s > 0 ? s : 0) : s;
    }
    a = z;
    if (acts) acts[l + 1] = a;
  }
  return a;
}

export function softmax(z) {
  let m = -Infinity;
  for (const v of z) if (v > m) m = v;
  const e = Array.from(z, v => Math.exp(v - m));
  const s = e.reduce((p, q) => p + q, 0);
  return e.map(v => v / s);
}

export function predictProba(net, x) { return softmax(forward(net, x)); }

/**
 * Train with mini-batch Adam.
 * loss: 'xent' (Y = int labels) | 'mse' (Y = numbers)
 */
export function train(net, X, Y, opts = {}) {
  const {
    epochs = 20, lr = 2e-3, batch = 128, l2 = 1e-4, loss = 'xent', classWeights = null,
    seed = 7, onEpoch = null, valX = null, valY = null, beta1 = 0.9, beta2 = 0.999, lrDecay = 0.97,
  } = opts;
  const rng = makeRng(seed);
  const L = net.sizes.length - 1;
  const mW = net.W.map(w => new Float64Array(w.length)), vW = net.W.map(w => new Float64Array(w.length));
  const mB = net.b.map(b => new Float64Array(b.length)), vB = net.b.map(b => new Float64Array(b.length));
  const gW = net.W.map(w => new Float64Array(w.length)), gB = net.b.map(b => new Float64Array(b.length));
  const idx = Array.from({ length: X.length }, (_, i) => i);
  const acts = new Array(L + 1);
  let step = 0, rate = lr;
  const history = [];

  for (let ep = 0; ep < epochs; ep++) {
    for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
    let lossSum = 0;
    for (let s0 = 0; s0 < idx.length; s0 += batch) {
      const end = Math.min(idx.length, s0 + batch), bs = end - s0;
      gW.forEach(g => g.fill(0)); gB.forEach(g => g.fill(0));
      for (let s = s0; s < end; s++) {
        const n = idx[s];
        const out = forward(net, X[n], acts);
        let delta;
        if (loss === 'xent') {
          const p = softmax(out), y = Y[n], cw = classWeights ? classWeights[y] : 1;
          lossSum += -Math.log(Math.max(1e-12, p[y])) * cw;
          delta = new Float64Array(p.length);
          for (let k = 0; k < p.length; k++) delta[k] = (p[k] - (k === y ? 1 : 0)) * cw;
        } else {
          const e = out[0] - Y[n];
          lossSum += e * e;
          delta = new Float64Array([e]);
        }
        for (let l = L - 1; l >= 0; l--) {
          const nIn = net.sizes[l], nOut = net.sizes[l + 1], a = acts[l], w = net.W[l];
          const gw = gW[l], gb = gB[l];
          for (let o = 0; o < nOut; o++) {
            const d = delta[o];
            if (!d) continue;
            gb[o] += d;
            const off = o * nIn;
            for (let i = 0; i < nIn; i++) gw[off + i] += d * a[i];
          }
          if (l > 0) {
            const prev = new Float64Array(nIn);
            for (let o = 0; o < nOut; o++) {
              const d = delta[o];
              if (!d) continue;
              const off = o * nIn;
              for (let i = 0; i < nIn; i++) prev[i] += w[off + i] * d;
            }
            for (let i = 0; i < nIn; i++) if (a[i] <= 0) prev[i] = 0;
            delta = prev;
          }
        }
      }
      step++;
      const bc1 = 1 - Math.pow(beta1, step), bc2 = 1 - Math.pow(beta2, step);
      for (let l = 0; l < L; l++) {
        adam(net.W[l], gW[l], mW[l], vW[l], bs, rate, l2, beta1, beta2, bc1, bc2);
        adam(net.b[l], gB[l], mB[l], vB[l], bs, rate, 0, beta1, beta2, bc1, bc2);
      }
    }
    rate *= lrDecay;
    const rec = { epoch: ep + 1, loss: lossSum / X.length };
    if (valX && valY) rec.val = evaluateLoss(net, valX, valY, loss);
    history.push(rec);
    if (onEpoch) onEpoch(rec);
  }
  return history;
}

function adam(p, g, m, v, bs, lr, l2, b1, b2, bc1, bc2) {
  for (let i = 0; i < p.length; i++) {
    const gi = g[i] / bs + l2 * p[i];
    m[i] = b1 * m[i] + (1 - b1) * gi;
    v[i] = b2 * v[i] + (1 - b2) * gi * gi;
    p[i] -= lr * (m[i] / bc1) / (Math.sqrt(v[i] / bc2) + 1e-8);
  }
}

export function evaluateLoss(net, X, Y, loss = 'xent') {
  let s = 0;
  for (let n = 0; n < X.length; n++) {
    const out = forward(net, X[n]);
    if (loss === 'xent') s += -Math.log(Math.max(1e-12, softmax(out)[Y[n]]));
    else { const e = out[0] - Y[n]; s += e * e; }
  }
  return s / X.length;
}

const r6 = v => +v.toPrecision(6);
export function netToJSON(net) {
  return { sizes: net.sizes, W: net.W.map(w => Array.from(w, r6)), b: net.b.map(b => Array.from(b, r6)) };
}
export function netFromJSON(j) {
  return { sizes: j.sizes, W: j.W.map(w => Float64Array.from(w)), b: j.b.map(b => Float64Array.from(b)) };
}
