// Tiny JSON-file store (debounced writes). Collections: workorders, defects, results.
import fs from 'node:fs';

export function createStore(file) {
  let db = { workorders: [], defects: [], results: [] };
  try { db = { ...db, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { /* fresh */ }
  let timer = null;
  const flush = () => { timer = null; fs.writeFile(file, JSON.stringify(db, null, 1), () => {}); };
  return {
    get: k => db[k],
    update(k, fn) { fn(db[k]); if (!timer) timer = setTimeout(flush, 400); },
  };
}
