// Writes the domain catalogue, diagnostic knowledge and procedures to one JSON file
// (public/models/kb.json) that the C# backend and the Unity client read, so the
// data has a single source: shared/*.js. Run `npm run export-kb` after editing those.
import fs from 'node:fs';
import * as C from '../shared/catalog.js';
import * as K from '../shared/knowledge.js';
import { SKILLS, PROCEDURES, ACT_VERB } from '../shared/procedures.js';
import { BKT_PARAMS, MASTERED } from '../shared/bkt.js';

const kb = {
  sim: C.SIM, vehicleTypes: C.VEHICLE_TYPES, components: C.COMPONENTS, sensors: C.SENSORS, faults: C.FAULTS, fleet: C.FLEET,
  leak: K.LEAK, priors: K.PRIORS, symptoms: K.SYMPTOMS, tests: K.TESTS,
  skills: SKILLS, procedures: PROCEDURES, actVerb: ACT_VERB, bkt: { ...BKT_PARAMS, mastered: MASTERED },
};
const out = new URL('../public/models/kb.json', import.meta.url);
fs.writeFileSync(out, JSON.stringify(kb));
console.log('wrote public/models/kb.json', fs.statSync(out).size, 'bytes');
