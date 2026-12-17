// RATHA self-test — `npm test`
// Exercises the shipped model bundle and the diagnosis engine end-to-end on freshly
// simulated data (different seeds from training). No server, no browser needed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PdMEngine } from '../shared/pdm.js';
import { FAULTS, SIM } from '../shared/catalog.js';
import { makeRng, sampleCondition, readSensors } from '../shared/sim.js';
import { Diagnoser, DX_FAULTS, oracle, optimalPath, parseSymptoms } from '../shared/diagnosis.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0, passed = 0;
const check = (name, ok, detail = '') => {
  (ok ? passed++ : failed++);
  console.log(`${ok ? '  PASS' : '  FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};

// ---------- 1. model bundle ----------
console.log('\n[1] Predictive-maintenance model bundle');
const bundlePath = path.join(ROOT, 'public/models/pdm.json');
check('bundle exists (run `npm run train` if not)', fs.existsSync(bundlePath));
if (!fs.existsSync(bundlePath)) process.exit(1);
const engine = new PdMEngine(JSON.parse(fs.readFileSync(bundlePath, 'utf8')));

function window(fault, d, seed) {
  const rng = makeRng(seed);
  const win = [];
  for (let i = 0; i < SIM.WINDOW; i++) {
    const cond = sampleCondition(rng, 'patrol', 'temperate', i * SIM.DT_HOURS);
    win.push(readSensors(cond, fault === 'NOM' ? {} : { [fault]: d }, rng));
  }
  return win;
}

// classification on unseen seeds, clearly-developed faults (d = 0.55)
let right = 0, total = 0;
const per = {};
for (const f of FAULTS) {
  per[f.id] = 0;
  for (let k = 0; k < 6; k++) {
    const a = engine.assess(window(f.id, 0.55, 90_000 + k * 31 + f.id.length));
    total++; if (a.top === f.id) { right++; per[f.id]++; }
  }
}
const acc = right / total;
check('classifier accuracy on unseen units ≥ 85%', acc >= 0.85, `${(acc * 100).toFixed(1)}% (${right}/${total})`);
const weak = Object.entries(per).filter(([, n]) => n < 4).map(([k]) => k);
check('every fault class recognised in ≥ 4/6 cases', weak.length === 0, weak.length ? 'weak: ' + weak.join(', ') : '');

// anomaly detector: healthy quiet, severe fault loud
const healthy = [0, 1, 2, 3, 4, 5].map(k => engine.assess(window('NOM', 0, 70_000 + k)));
const alarms = healthy.filter(a => a.anomaly.alarm).length;
check('anomaly detector quiet on healthy units', alarms <= 1, `${alarms}/6 false alarms`);
const sick = engine.assess(window('COOL', 0.8, 71_000));
check('anomaly detector fires on severe coolant fault', sick.anomaly.alarm, `score ${sick.anomaly.score.toFixed(1)}`);
check('severe fault gets an RUL estimate with a 90% band', !!sick.rul && sick.rul.lo <= sick.rul.mean && sick.rul.mean <= sick.rul.hi,
  sick.rul ? `${Math.round(sick.rul.mean)} h [${Math.round(sick.rul.lo)}–${Math.round(sick.rul.hi)}]` : 'none');
check('health index ordered: healthy > severe', healthy[0].hi > sick.hi, `${healthy[0].hi.toFixed(2)} vs ${sick.hi.toFixed(2)}`);

// ---------- 2. Bayesian diagnosis ----------
console.log('\n[2] Bayesian fault diagnosis (A5)');
let solved = 0, steps = 0;
const rng = makeRng(4242);
for (const truth of DX_FAULTS.filter(f => f !== 'NOM')) {
  for (let trial = 0; trial < 5; trial++) {
    const dx = new Diagnoser();
    let n = 0;
    while (dx.confidence().top.p < 0.9 && n < 10) {
      const next = dx.rankTests()[0];
      if (!next) break;
      dx.observe(next.test.id, oracle(next.test.id, truth, () => rng()));
      n++;
    }
    steps += n;
    if (dx.ranked()[0].id === truth) solved++;
  }
}
const runs = (DX_FAULTS.length - 1) * 5;
check('information-gain troubleshooting finds the true fault ≥ 80%', solved / runs >= 0.8, `${solved}/${runs}, avg ${(steps / runs).toFixed(1)} tests`);
const opt = optimalPath('AIRF');
check('optimal path for air-filter fault ends on AIRF', opt.final.id === 'AIRF', `${opt.path.length} tests, ${opt.minutes} min`);

// ---------- 3. complaint NLP ----------
console.log('\n[3] Crew-complaint symptom extraction');
const cases = [
  ['Losing power on hills, black smoke, no overheating', ['+power_loss', '+black_smoke', '-overheat']],
  ['engine knocking; white smoke at start-up', ['+knock', '+white_smoke']],
];
for (const [text, want] of cases) {
  const got = parseSymptoms(text).map(s => (s.present ? '+' : '-') + s.id);
  const ok = want.every(w => got.includes(w));
  check(`"${text}"`, ok, got.join(' '));
}

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
