// RATHA — physics-of-failure simulator.
// One model generates (a) the ML training corpus and (b) live fleet telemetry,
// so the deployed models see exactly the distribution they were trained on.
import { SIM, HEALTH_SENSORS } from './catalog.js';

// ---------- seeded RNG ----------
export function makeRng(seed = 1) {
  let a = seed >>> 0;
  const rnd = () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let spare = null;
  rnd.gauss = () => {
    if (spare !== null) { const s = spare; spare = null; return s; }
    let u, v, s;
    do { u = rnd() * 2 - 1; v = rnd() * 2 - 1; s = u * u + v * v; } while (s >= 1 || s === 0);
    const m = Math.sqrt(-2 * Math.log(s) / s);
    spare = v * m; return u * m;
  };
  rnd.range = (lo, hi) => lo + (hi - lo) * rnd();
  rnd.pick = arr => arr[Math.floor(rnd() * arr.length)];
  rnd.int = (lo, hi) => Math.floor(rnd.range(lo, hi + 1));
  return rnd;
}

// ---------- operating conditions ----------
const PROFILES = {
  garrison: { rpm: [700, 1300],  load: [0.08, 0.32] },
  road:     { rpm: [1450, 2000], load: [0.32, 0.60] },
  cross:    { rpm: [1650, 2250], load: [0.52, 0.88] },
  combat:   { rpm: [1850, 2400], load: [0.70, 1.00] },
};
const MIXES = {
  patrol: { garrison: 0.30, road: 0.45, cross: 0.20, combat: 0.05 },
  road:   { garrison: 0.25, road: 0.60, cross: 0.12, combat: 0.03 },
  cross:  { garrison: 0.15, road: 0.25, cross: 0.48, combat: 0.12 },
  combat: { garrison: 0.10, road: 0.20, cross: 0.40, combat: 0.30 },
};
const CLIMATE = { desert: 36, temperate: 22, alpine: 4 };

export function sampleCondition(rng, mix = 'patrol', climate = 'temperate', tHours = 0) {
  const m = MIXES[mix] || MIXES.patrol;
  let u = rng(), prof = 'garrison';
  for (const [k, w] of Object.entries(m)) { if ((u -= w) <= 0) { prof = k; break; } }
  const p = PROFILES[prof];
  const z = rng();                              // couples rpm and load
  const rpm = p.rpm[0] + (p.rpm[1] - p.rpm[0]) * (0.7 * z + 0.3 * rng());
  const load = p.load[0] + (p.load[1] - p.load[0]) * (0.6 * z + 0.4 * rng());
  const amb = (CLIMATE[climate] ?? 22) + 7 * Math.sin((tHours / 24) * 2 * Math.PI) + 2.5 * rng.gauss();
  return { rpm, load, amb, profile: prof };
}

// ---------- sensor model ----------
// Nominal physics as a function of operating condition.
export function nominal(c) {
  const r = c.rpm / 2200, L = c.load, A = c.amb;
  return {
    oil_t: 84 + 0.28 * (A - 25) + 16 * L + 4 * r,
    oil_p: 2.6 + 2.0 * r - 0.4 * L,
    cool_t: 80 + 0.32 * (A - 25) + 11 * L,
    cool_lvl: 97,
    egt: 330 + 260 * L + 40 * r,
    egt_sd: 16 + 6 * L,
    boost: 0.15 + 2.1 * L * r,
    dp_air: 1.2 + 3.0 * r * r,
    vib_hi: 1.1 + 0.9 * r,
    vib_lo: 1.4 + 1.2 * L + 0.4 * r,
    batt_v: 21.6 + 0.03 * (A - 25),
    hyd_p: 182 + 6 * L,
    trans_t: 76 + 0.22 * (A - 25) + 15 * L,
    slip: 0.5 + 0.3 * L,
    fuel: 6 + 72 * L * r,
    susp: 2.2 + 1.0 * L,
  };
}

export const NOISE = {
  oil_t: 1.2, oil_p: 0.08, cool_t: 1.0, cool_lvl: 0.6, egt: 8, egt_sd: 2.5, boost: 0.05,
  dp_air: 0.15, vib_hi: 0.18, vib_lo: 0.22, batt_v: 0.18, hyd_p: 2.5, trans_t: 1.3,
  slip: 0.08, fuel: 1.6, susp: 0.5,
};

// Fault signatures: additive effects as a function of damage d ∈ [0,1].
const P = Math.pow;
export const SIGNATURES = {
  BRG:   (d, c, y) => { y.vib_hi += 5.5 * P(d, 1.5); y.oil_t += 7 * d * d; y.oil_p -= 1.1 * P(d, 1.8); y.vib_lo += 0.6 * d; },
  COOL:  (d, c, y) => { y.cool_t += (14 + 12 * c.load) * P(d, 1.6); y.cool_lvl -= 30 * P(d, 1.2); y.oil_t += 5 * d * d; },
  INJ:   (d, c, y) => { y.egt_sd += 55 * P(d, 1.3); y.fuel += 9 * d * c.load; y.egt += 20 * d; y.vib_lo += 0.7 * P(d, 1.5); },
  AIRF:  (d, c, y) => { const r = c.rpm / 2200; y.dp_air += 5.5 * P(d, 1.5) * (r * r + 0.3); y.boost -= 0.35 * d * d * c.load; y.egt += 40 * P(d, 1.5); y.fuel += 3 * d; },
  TURBO: (d, c, y) => { y.boost -= 0.8 * P(d, 1.4) * c.load; y.egt += 55 * P(d, 1.5); y.vib_hi += 1.8 * d * d; y.oil_t += 3 * d; y.fuel += 4 * d; },
  BATT:  (d, c, y) => { y.batt_v -= 4.0 * P(d, 1.6) * (1 + 0.01 * Math.max(0, 20 - c.amb)); },
  HYD:   (d, c, y) => { y.hyd_p -= 50 * P(d, 1.4); y.vib_lo += 0.3 * d; },
  TRANS: (d, c, y) => { y.trans_t += (10 + 18 * c.load) * P(d, 1.5); y.slip += 5 * P(d, 1.8); y.vib_lo += 1.0 * d; },
  SUSP:  (d, c, y) => { y.susp += 16 * P(d, 1.3); y.vib_lo += 2.2 * P(d, 1.2); },
};

/** Generate one sensor snapshot. damage: { FAULT_ID: d } */
export function readSensors(cond, damage, rng, noiseScale = 1) {
  const y = nominal(cond);
  for (const [f, d] of Object.entries(damage || {})) if (d > 0 && SIGNATURES[f]) SIGNATURES[f](Math.min(d, 1.15), cond, y);
  for (const k of HEALTH_SENSORS) y[k] += NOISE[k] * noiseScale * rng.gauss();
  y.cool_lvl = Math.min(100, y.cool_lvl);
  y.slip = Math.max(0, y.slip);
  y.rpm = cond.rpm; y.load = cond.load; y.amb = cond.amb;
  return y;
}

// ---------- degradation dynamics ----------
// dd/dt = r · (0.35 + 0.65·load) · (1 + 2.5·d) · ε   — convex, load-accelerated wear.
export function stepDamage(d, rate, cond, rng, dt = SIM.DT_HOURS) {
  const eps = Math.exp(0.12 * rng.gauss());
  return d + rate * (0.35 + 0.65 * cond.load) * (1 + 2.5 * d) * dt * eps;
}

export function randomRate(rng) { return rng.range(0.0012, 0.0042); }

/**
 * Simulate one unit run-to-failure (or a healthy run for 'NOM').
 * Returns { fault, samples: [{t, d, sensors}], failT }.
 */
export function simulateUnit({ fault = 'NOM', seed = 1, mix, climate, healthyHours, maxHours = 900 } = {}) {
  const rng = makeRng(seed);
  mix = mix || rng.pick(['patrol', 'road', 'cross', 'combat']);
  climate = climate || rng.pick(['desert', 'temperate', 'alpine']);
  const rate = randomRate(rng);
  const onset = healthyHours ?? rng.range(10, 90);
  const samples = [];
  let d = 0, t = 0;
  const end = fault === 'NOM' ? rng.range(180, 320) : maxHours;
  while (t < end) {
    const cond = sampleCondition(rng, mix, climate, t);
    if (fault !== 'NOM' && t >= onset) d = stepDamage(d, rate, cond, rng);
    const dmg = fault === 'NOM' ? {} : { [fault]: d };
    samples.push({ t, d, sensors: readSensors(cond, dmg, rng) });
    if (d >= 1) break;
    t += SIM.DT_HOURS;
  }
  return { fault, rate, mix, climate, samples, failT: fault === 'NOM' ? null : t };
}
