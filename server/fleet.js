// RATHA server — live fleet digital twins: physics-of-failure simulation + ML assessment each tick.
import { FLEET, FAULTS, FAULT_BY_ID, SIM, VEHICLE_TYPES } from '../shared/catalog.js';
import { makeRng, sampleCondition, readSensors, stepDamage, randomRate } from '../shared/sim.js';

const HISTORY = 480;   // samples kept per vehicle (240 engine-hours)

// Seeded scenario so every demo starts interesting.
const SEED_FAULTS = {
  A02: { fault: 'AIRF', d: 0.24 },     // developing — AI flags it within hours
  A05: { fault: 'TURBO', d: 0.36 },
  B01: { fault: 'COOL', d: 0.62 },     // the one vehicle that is already near failure
  B03: { fault: 'TRANS', d: 0.16 },
  B04: { fault: 'HYD', d: 0.08 },      // incipient — below detection at start
  M02: { fault: 'BATT', d: 0.30 },
};

export class Fleet {
  constructor(engine, { onAlert } = {}) {
    this.engine = engine;
    this.onAlert = onAlert || (() => {});
    this.rng = makeRng(20261218);
    this.speed = 0.02;              // "Demo": one sample per 50 s, so the seeded fleet stays usable for 30+ min
    this.pending = 0;
    this.randomFaults = true;
    this.simHours = 0;
    this.alerts = [];
    this.alertSeq = 1;
    this.vehicles = FLEET.map((v, i) => this._init(v, i));
    this.assessAll(true);
  }

  _init(v, i) {
    const rng = makeRng(1000 + i * 37);
    const seed = SEED_FAULTS[v.id];
    const veh = { ...v, typeInfo: VEHICLE_TYPES[v.type], rng, damage: {}, rates: {}, buffer: [], hours: 1200 + Math.round(rng() * 2400), failed: null, assessment: null, lastStatus: 'FMC', lastTop: 'NOM', alerted: {} };
    // pre-roll history so trends exist from the first frame
    let d = 0;
    const rate = randomRate(rng);
    for (let k = 0; k < HISTORY; k++) {
      const cond = sampleCondition(rng, v.mix, v.climate, k * SIM.DT_HOURS);
      if (seed) {
        const remaining = HISTORY - k;
        // ramp so the target damage is reached exactly at the end of the pre-roll
        const target = seed.d * Math.pow(1 - remaining / HISTORY, 1.6);
        d = Math.max(d, target);
      }
      veh.buffer.push(readSensors(cond, seed ? { [seed.fault]: d } : {}, rng));
    }
    if (seed) { veh.damage[seed.fault] = seed.d; veh.rates[seed.fault] = rate; }
    return veh;
  }

  byId(id) { return this.vehicles.find(v => v.id === id); }

  tick() {
    if (this.speed <= 0) return;
    this.pending += this.speed;
    if (this.pending < 0.999) return;
    for (; this.pending >= 0.999; this.pending--) {
      this.simHours += SIM.DT_HOURS;
      for (const v of this.vehicles) this._step(v);
    }
    this.assessAll();
  }

  _step(v) {
    const cond = sampleCondition(v.rng, v.mix, v.climate, this.simHours);
    v.hours += SIM.DT_HOURS;
    for (const f of Object.keys(v.damage)) {
      if (v.damage[f] >= 1) continue;
      v.damage[f] = stepDamage(v.damage[f], v.rates[f], cond, v.rng);
      if (v.damage[f] >= 1 && !v.failed) {
        v.failed = f;
        this._alert(v, 'critical', `${FAULT_BY_ID[f].name} — functional failure. Vehicle grounded.`, f);
      }
    }
    // spontaneous onset of new degradation (rare)
    if (this.randomFaults && !Object.keys(v.damage).length && v.rng() < SIM.DT_HOURS / 2600) {
      const f = v.rng.pick(FAULTS.slice(1)).id;
      v.damage[f] = 0.001; v.rates[f] = randomRate(v.rng);
    }
    v.buffer.push(readSensors(cond, v.damage, v.rng));
    if (v.buffer.length > HISTORY) v.buffer.shift();
  }

  assessAll(silent = false) {
    if (!this.engine) return;
    for (const v of this.vehicles) {
      const a = this.engine.assess(v.buffer.slice(-SIM.WINDOW));
      if (v.failed) { a.status = 'NMC'; a.hi = Math.min(a.hi, 0.05); a.rul = { mean: 0, lo: 0, hi: 0, sigma: 0 }; }
      v.assessment = a;
      if (!silent) this._watch(v, a);
      v.lastStatus = a.status;
    }
  }

  _watch(v, a) {
    const rank = { FMC: 0, PMC: 1, NMC: 2 };
    if (a.faulty && a.topProb > 0.7 && v.lastTop !== a.top && !v.alerted[a.top]) {
      v.alerted[a.top] = true;
      const r = a.rul ? ` RUL ${Math.round(a.rul.mean)} h (90%: ${Math.round(a.rul.lo)}–${Math.round(a.rul.hi)} h).` : '';
      this._alert(v, 'caution', `AI predicts ${FAULT_BY_ID[a.top].name} (${Math.round(a.topProb * 100)}%).${r}`, a.top);
    }
    if (a.faulty) v.lastTop = a.top;
    if (rank[a.status] > rank[v.lastStatus] && !v.failed) {
      this._alert(v, a.status === 'NMC' ? 'warning' : 'caution', `Readiness ${v.lastStatus} → ${a.status}.`, a.top);
    }
  }

  _alert(v, level, text, fault) {
    const al = { id: this.alertSeq++, ts: Date.now(), simHours: this.simHours, vehicle: v.id, name: v.name, level, text, fault: fault || null };
    this.alerts.unshift(al);
    this.alerts.length = Math.min(this.alerts.length, 120);
    this.onAlert(al);
  }

  inject(id, fault, { d = 0.35, rate } = {}) {
    const v = this.byId(id);
    if (!v || !FAULT_BY_ID[fault] || fault === 'NOM') return false;
    v.damage[fault] = Math.max(v.damage[fault] || 0, d);
    v.rates[fault] = rate || Math.max(v.rates[fault] || 0, 0.0035);
    v.alerted[fault] = false;
    this._resample(v);              // show the fault now, not after a full window of new samples
    this._alert(v, 'info', `Instructor injected fault: ${FAULT_BY_ID[fault].name} at ${Math.round(d * 100)}% severity.`, fault);
    this.assessAll();
    return true;
  }

  repair(id, fault) {
    const v = this.byId(id);
    if (!v) return false;
    const list = fault ? [fault] : Object.keys(v.damage);
    for (const f of list) { delete v.damage[f]; delete v.rates[f]; v.alerted[f] = false; }
    if (!fault || v.failed === fault) v.failed = null;
    v.lastTop = 'NOM';
    this._resample(v);              // purge degraded history so the window reflects the repaired state
    this._alert(v, 'info', `Maintenance completed${fault ? ': ' + FAULT_BY_ID[fault].name : ''}. Returned to service.`, fault || null);
    this.assessAll(true);
    return true;
  }

  /** Rewrite the assessment window so it reflects the vehicle's current damage. */
  _resample(v) {
    for (let k = v.buffer.length - SIM.WINDOW; k < v.buffer.length; k++) {
      v.buffer[k] = readSensors(sampleCondition(v.rng, v.mix, v.climate, this.simHours), v.damage, v.rng);
    }
  }

  summary(v) {
    const a = v.assessment || {};
    return {
      id: v.id, name: v.name, type: v.type, hull: v.hull, climate: v.climate, mix: v.mix, hours: Math.round(v.hours),
      status: a.status, hi: a.hi, top: a.top, topProb: a.topProb, faulty: a.faulty, failed: v.failed,
      rul: a.rul ? { mean: a.rul.mean, lo: a.rul.lo, hi: a.rul.hi } : null,
      anomaly: a.anomaly ? { score: a.anomaly.score, alarm: a.anomaly.alarm } : null,
      health: a.health, probs: a.probs,
      last: v.buffer[v.buffer.length - 1],
    };
  }

  snapshot() {
    const vs = this.vehicles.map(v => this.summary(v));
    const counts = { FMC: 0, PMC: 0, NMC: 0 };
    vs.forEach(v => counts[v.status]++);
    return { t: Date.now(), simHours: this.simHours, speed: this.speed, randomFaults: this.randomFaults, counts, readiness: (counts.FMC + 0.5 * counts.PMC) / vs.length, vehicles: vs };
  }

  detail(id, n = 240) {
    const v = this.byId(id);
    if (!v) return null;
    const full = this.engine ? this.engine.assess(v.buffer.slice(-SIM.WINDOW), { withExplain: true }) : null;
    if (full && v.failed) { full.status = 'NMC'; }
    // trailing health-index history (assess every 4th sample to keep it cheap)
    const hiHist = [];
    if (this.engine) for (let e = Math.max(SIM.WINDOW, v.buffer.length - n); e <= v.buffer.length; e += 4) {
      const a = this.engine.assess(v.buffer.slice(e - SIM.WINDOW, e));
      hiHist.push({ k: e, hi: a.hi, rul: a.rul ? a.rul.mean : null, lo: a.rul ? a.rul.lo : null, up: a.rul ? a.rul.hi : null, top: a.top, score: a.anomaly.score });
    }
    return { ...this.summary(v), assessment: full, history: v.buffer.slice(-n), hiHistory: hiHist, typeInfo: v.typeInfo, truth: { damage: v.damage } };
  }
}
