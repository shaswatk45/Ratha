// Writes backend/Ratha.Tests/golden.json: reference outputs of the JavaScript core that the
// C# port must reproduce. Run `npm run golden` after changing shared/*.js or the model.
import fs from 'node:fs';
import { PdMEngine } from '../shared/pdm.js';
import { Fleet } from '../server/fleet.js';
import { Diagnoser, DX_FAULTS, parseSymptoms } from '../shared/diagnosis.js';
import { SYMPTOMS } from '../shared/knowledge.js';
import { makeRng } from '../shared/sim.js';

const engine = new PdMEngine(JSON.parse(fs.readFileSync(new URL('../public/models/pdm.json', import.meta.url), 'utf8')));

// ---------- a scripted fleet run: wear, a planted fault, a repair, then breakdowns ----------
const fleet = new Fleet(engine);
fleet.speed = 1;
const strip = s => { const { t, ...rest } = s; return rest; };
const frames = [];
const frame = label => frames.push({ label, snapshot: strip(fleet.snapshot()) });
const run = n => { for (let i = 0; i < n; i++) fleet.tick(); };
frame('start');
run(60); frame('60 ticks');
fleet.inject('A01', 'TURBO', { d: 0.5 }); frame('A01 fault planted');
run(40); frame('100 ticks');
fleet.repair('B01', 'COOL'); fleet.repair('A02'); frame('B01 and A02 repaired');
run(700); frame('800 ticks');
const alerts = fleet.alerts.map(({ ts, ...a }) => a);
const detail = fleet.detail('A05', 60);

// ---------- diagnosis: random evidence, with and without the classifier ----------
const rng = makeRng(77);
const diagnoses = [];
for (let i = 0; i < 40; i++) {
  const ml = i % 2 ? Object.fromEntries(DX_FAULTS.map(f => [f, rng() ** 4])) : null;
  const dx = new Diagnoser({ ml });
  const evidence = {};
  for (const s of SYMPTOMS) if (rng() < 0.2) evidence[s.id] = rng() < 0.6;
  for (const t of dx.rankTests().slice(0, 4)) if (rng() < 0.5) evidence[t.test.id] = rng() < 0.4;
  for (const [id, v] of Object.entries(evidence)) dx.observe(id, v);
  diagnoses.push({
    ml, evidence, ranked: dx.ranked(), question: dx.bestQuestion()?.symptom.id ?? null,
    tests: dx.rankTests().map(t => ({ id: t.test.id, gain: t.gain, pPos: t.pPos, perMin: t.perMin })),
  });
}

const complaints = [
  'Losing power on hills, black smoke, no overheating', 'engine knocking; white smoke at start-up',
  "Won't start this morning, lights are dim", 'Heavy steering and turret slow but no hydraulic leak',
  'Not overheating and gears slipping with a burning smell', 'Nothing unusual to report', '',
].map(text => ({ text, found: parseSymptoms(text) }));

const out = new URL('../backend/Ratha.Tests/golden.json', import.meta.url);
fs.writeFileSync(out, JSON.stringify({ frames, alerts, detail, diagnoses, complaints }));
console.log('wrote golden.json', (fs.statSync(out).size / 1024).toFixed(0), 'KB');
