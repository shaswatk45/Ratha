// RATHA: everything that moves on the VR base, and the events that can be started or that start by themselves.
//   always      convoy on the ring road, crew and a marching platoon, crane, welder, radar, tanks firing on the range
//   on request  drive any vehicle and fire on the range, fly the helicopter, inspection drone, engine-fire drill, flypast, dust storm, scramble
import * as THREE from 'three';
import { RealVehicle, LAYER, shapeOf, CAMOUFLAGE } from './realvehicle.js';
import { Batch, HALL, KIND, surfaceMaterial, surfaceUniforms } from './surfaces.js';
import { PAD, POOL, RANGE, TOWER, groundY, roadAt } from './base.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp, R = a => (Math.random() - 0.5) * 2 * a, ease = k => k * k * (3 - 2 * k);
const wrapA = a => ((((a + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
export const BODY = { MBT: [3.95, 1.95], APC: [4.05, 1.75], TRK: [4.3, 1.45] };       // half length and half width
const SEAT = { MBT: [-0.4, 3.42, 0.55], APC: [1.1, 3.0, 0], TRK: [2.7, 3.75, 0] }, TOP = { MBT: 11, APC: 16, TRK: 17 };
export const EXHAUST = { MBT: [-3.95, 1.15, 0.5], APC: [-3.7, 2.1, -1.0], TRK: [1.25, 3.25, -1.05] };

const named = (name, o) => { o.name = name; return o; };   // ml/export-base.mjs finds the parts by name

export function createLife({ stage, base, fx, sound, tell, duty, onScanned, addYaw }) {
  const { scene, camera } = stage, group = new THREE.Group(); scene.add(group); const eye = camera.position, tmp = V(), tmp2 = V(), dir = V();
  const bodies = [], actors = [], far = p => Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z);
  const solidMesh = (batch, mat = surfaceMaterial({ dust: 0.3 })) => { const m = new THREE.Mesh(batch.build(), mat); m.castShadow = m.receiveShadow = true; m.layers.enable(LAYER.SOLID); m.layers.enable(LAYER.MIRROR); return m; };
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d), cyl = (a, b, h, n = 12, axis = 'y') => { const g = new THREE.CylinderGeometry(a, b, h, n); if (axis === 'x') g.rotateZ(Math.PI / 2); if (axis === 'z') g.rotateX(Math.PI / 2); return g; };
  const P = { color: 0x4a5230, rough: 0.75, metal: 0.1, kind: KIND.PAINT }, DK = { color: 0x2a2c22, rough: 0.6, metal: 0.4, kind: KIND.METAL }, GL = { color: 0x161b16, rough: 0.1, metal: 0.6, kind: KIND.GLASS }, OR = { color: 0xb8441a, rough: 0.55, metal: 0.1, kind: KIND.PAINT };

  /** Puts a vehicle on the base: it is drawn, casts a soft shadow, and can be walked round and collided with. */
  function place(model, x, z, a) { model.root.position.set(x, groundY(x, z), z); model.root.rotation.set(0, a, 0); group.add(model.root); model.root.updateMatrixWorld(true); const b = { model, x, z, a, v: 0, hl: BODY[model.type][0], hw: BODY[model.type][1], blob: base.contacts.add(x, model.root.position.y, z, a, BODY[model.type][0] * 2 + 1.6, BODY[model.type][1] * 2 + 1.2) }; bodies.push(b); return b; }
  function settle(b) { const [hl, hw] = [b.hl, b.hw], c = Math.cos(b.a), s = -Math.sin(b.a), h = (f, r) => groundY(b.x + c * f - s * r, b.z + s * f + c * r), f = h(hl * 0.7, 0), k = h(-hl * 0.7, 0), r = h(0, hw), l = h(0, -hw), m = b.model.root; m.position.set(b.x, (f + k + r + l) / 4, b.z); m.rotation.set(Math.atan2(r - l, 2 * hw) * -1, b.a, Math.atan2(f - k, hl * 1.4), 'YZX'); base.contacts.set(b.blob, b.x, m.position.y, b.z, b.a, hl * 2 + 1.6, hw * 2 + 1.2); b.model.moving = true; }
  /** Pushes a circle out of walls and vehicles. Returns true if it touched something. */
  function push(p, r, skip = null, high = 0) {
    let hit = false;
    for (const [x0, x1, z0, z1, top] of base.blocks) { if (high > top || p.x < x0 - r || p.x > x1 + r || p.z < z0 - r || p.z > z1 + r) continue; const d = [p.x - x0 + r, x1 + r - p.x, p.z - z0 + r, z1 + r - p.z], i = d.indexOf(Math.min(...d)); if (i === 0) p.x = x0 - r; else if (i === 1) p.x = x1 + r; else if (i === 2) p.z = z0 - r; else p.z = z1 + r; hit = true; }
    for (const b of solids()) { if (b === skip) continue; const dx = p.x - b.x, dz = p.z - b.z; if (Math.abs(dx) + Math.abs(dz) > 14) continue; const c = Math.cos(b.a), s = -Math.sin(b.a); let f = dx * c + dz * s, q = -dx * s + dz * c; const L = b.hl + r, W = b.hw + r; if (Math.abs(f) >= L || Math.abs(q) >= W) continue; if (L - Math.abs(f) < W - Math.abs(q)) f = Math.sign(f || 1) * L; else q = Math.sign(q || 1) * W; p.x = b.x + f * c - q * s; p.z = b.z + f * s + q * c; hit = true; }
    return hit;
  }

  // ---------- rows of parked vehicles: one shape drawn many times; the ones you stand next to become real ----------
  const rows = [], parked = [], M = new THREE.Matrix4(), Q = new THREE.Quaternion(), up = V(0, 1, 0), one = V(1, 1, 1), none = new THREE.Matrix4().makeScale(0, 0, 0);
  /** The same vehicle seen from 50 m or more: about 300 triangles instead of 6,000. */
  function distant(type) {
    const g = new Batch(), tank = type === 'MBT', [hl, hw] = BODY[type], S = shapeOf(type), at = S.place.turret; S.far.body.computeBoundingBox(); const top = S.far.body.boundingBox.max.y;
    const slab = (w, h, d, cut) => { const q = box(w, h, d), v = q.attributes.position; for (let i = 0; i < v.count; i++) if (v.getX(i) > 0 && v.getY(i) > 0) v.setX(i, v.getX(i) - cut); q.computeVertexNormals(); return q; };
    const n = tank ? 7 : type === 'APC' ? 4 : 3, r = tank ? 0.34 : 0.56; for (const s of [-1, 1]) { for (let i = 0; i < n; i++) g.add(cyl(r, r, 0.42, 9, 'z'), DK, [-hl * 0.74 + (i * hl * 1.48) / (n - 1), r, s * (hw - 0.26)]); if (tank) { g.add(box(hl * 1.8, 0.12, 0.5), DK, [0, 0.08, s * (hw - 0.27)]); g.add(box(hl * 1.86, 0.5, 0.08), P, [0, 1.02, s * hw]); } }
    if (type === 'TRK') { g.add(slab(hl * 0.62, 1.7, hw * 1.9, 0.5), P, [hl * 0.62, 1.75, 0]); g.add(box(hl * 1.24, 1.9, hw * 1.92), P, [-hl * 0.36, 2.1, 0]); g.add(box(hl * 1.9, 0.3, 1), DK, [0, 0.85, 0]); g.add(box(0.05, 0.6, hw * 1.6), GL, [hl * 0.8, 2.2, 0], [0, 0, 0.45]); }
    else g.add(slab(hl * 1.92, tank ? 0.8 : 1.35, hw * 1.96, tank ? 1.5 : 1.1), P, [0, tank ? 1.15 : 1.35, 0]);
    if (at) { const y = tank ? at.y + 0.3 : Math.min(at.y + 0.2, top + 0.3); g.add(slab(tank ? 3.6 : 1.4, tank ? 0.75 : 0.5, tank ? 2.7 : 1.2, tank ? 1.1 : 0.3), P, [at.x, y, at.z]); g.add(cyl(tank ? 0.075 : 0.04, tank ? 0.085 : 0.05, tank ? 5.2 : 1.9, 7, 'x'), P, [at.x + (tank ? 4.1 : 1.5), y, at.z]); }
    return g.build();
  }
  function row(type, spots) {
    const S = shapeOf(type), mat = surfaceMaterial({ camo: CAMOUFLAGE[type] }), parts = [[S.far.body, V()]]; if (S.far.turret) parts.push([S.far.turret, S.place.turret]); parts.push([(shapeOf(type).distant = distant(type)), V(), true]);
    const r = { list: [], meshes: parts.map(([g, at, low]) => { const m = new THREE.InstancedMesh(g, mat, spots.length); m.castShadow = !low; m.receiveShadow = true; m.layers.enable(LAYER.SOLID); group.add(m); return { m, at, low: !!low }; }) };
    spots.forEach(([x, z, a]) => { const e = { row: r, x, z, a, type, hl: BODY[type][0], hw: BODY[type][1], gone: false }; parked.push(e); r.list.push(e); base.contacts.add(x, 0, z, a, e.hl * 2 + 1.6, e.hw * 2 + 1.2); }); rows.push(r);
  }
  /** Sorts every parked vehicle into near and distant; taken ones are left out. */
  function sortRows() {
    for (const r of rows) {
      let key = ''; for (const e of r.list) { const d = Math.hypot(e.x - eye.x, e.z - eye.z); if (e.low === undefined || d > 50) e.low = true; if (d < 44) e.low = false; key += e.gone || e.hid ? '-' : e.low ? 'l' : 'n'; } if (key === r.key) continue; r.key = key;
      for (const { m, at, low } of r.meshes) { let n = 0; for (const e of r.list) if (!e.gone && !e.hid && e.low === low) { Q.setFromAxisAngle(up, e.a); m.setMatrixAt(n++, M.compose(tmp.copy(at).applyQuaternion(Q).add(tmp2.set(e.x, 0, e.z)), Q, one)); } m.count = n; m.visible = n > 0; m.instanceMatrix.needsUpdate = true; if (n) m.computeBoundingSphere(); }
    }
  }
  const show = (e, on) => { e.hid = !on; };
  const grid = []; for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) grid.push([-97 + i * 14.5, 57 + j * 10, 0]); row('MBT', grid);
  row('APC', [55, 65, 75, 85, 95, 105].map(z => [84, z, Math.PI])); row('TRK', [55, 65, 75, 85, 95, 105].map(z => [98, z, Math.PI]));
  let guest = null;
  function guests() {
    let best = null, bd = 15; for (const e of parked) { if (e.gone) continue; const d = Math.hypot(e.x - eye.x, e.z - eye.z); if (d < bd) { bd = d; best = e; } }
    if (guest && best && best !== guest.e && bd > Math.hypot(guest.e.x - eye.x, guest.e.z - eye.z) - 1.2) return;
    if (guest?.e === best) return;
    if (guest) { show(guest.e, true); guest.b.model.root.visible = false; guest.b.off = true; }
    if (!best) { guest = null; return; }
    let b = pool[best.type]; if (!b) { b = pool[best.type] = place(new RealVehicle(best.type, { name: { MBT: 'BASTION', APC: 'ATLAS', TRK: 'MULE' }[best.type], hullNo: 'RESERVE' }), best.x, best.z, best.a); b.driveOnly = true; }
    b.off = false; b.x = best.x; b.z = best.z; b.a = best.a; b.model.root.visible = true; settle(b); show(best, false); guest = { e: best, b };
  }
  const pool = {}, solids = () => [...bodies.filter(b => !b.off && b !== driver?.b), ...parked.filter(e => !e.gone && e !== guest?.e)];

  // ---------- convoy on the ring road ----------
  const convoy = ['APC', 'MBT', 'TRK', 'TRK', 'MBT', 'APC'].map((t, i) => { const b = place(new RealVehicle(t, { interactive: false }), 0, -60, 0); b.at = 330 - i * 19; b.gap = 0; b.model.goal.lights = 1; return b; }); let pace = 7; const onRoad = {};
  function convoyTick(dt) {
    let want = scramble > 0 ? 12 : 7; const lead = convoy[0];
    if (driver) { roadAt(lead.at + 12, onRoad); if (Math.hypot(driver.b.x - onRoad.x, driver.b.z - onRoad.z) < 9) want = 0; } roadAt(lead.at + 9, onRoad); if (Math.hypot(eye.x - onRoad.x, eye.z - onRoad.z) < 6 && eye.y < 4) want = 0;
    pace += clamp(want - pace, -6 * dt, 2 * dt);
    convoy.forEach((b, i) => { b.at += pace * dt; roadAt(b.at, onRoad); b.x = onRoad.x + Math.sin(onRoad.a) * -2.1; b.z = onRoad.z + Math.cos(onRoad.a) * 2.1; b.a = -onRoad.a; const d = Math.hypot(b.x - eye.x, b.z - eye.z); if (d < 260) { b.model.root.position.set(b.x, 0.012 * Math.sin(fxTime * 9 + i), b.z); b.model.root.rotation.set(0, b.a, 0.004 * Math.sin(fxTime * 5 + i * 2)); base.contacts.set(b.blob, b.x, 0, b.z, b.a, b.hl * 2 + 1.6, b.hw * 2 + 1.2); if (pace > 1 && d < 170 && Math.random() < dt * 5) fx.dust(tmp.set(b.x - Math.cos(b.a) * 4, 0, b.z + Math.sin(b.a) * 4), 0.8); if (d < 45) b.model.moving = true; } });
  }

  // ---------- firing range ----------
  const gunners = [-40, -20, 20, 40].map((x, i) => { const b = place(new RealVehicle('MBT', { interactive: false }), x, RANGE.z, -Math.PI / 2); b.wait = 5 + i * 3; return b; });
  const boards = new Batch(); boards.add(box(0.12, 2.6, 4.4), { color: 0x8c3a1c, rough: 0.9, kind: KIND.CANVAS }, [0, 2.3, 0]); boards.add(box(0.14, 1.3, 1.9), { color: 0xc9b98a, rough: 0.9, kind: KIND.CANVAS }, [-0.02, 2.3, 0]); boards.add(box(0.16, 0.5, 0.7), { color: 0x8c3a1c, rough: 0.9, kind: KIND.CANVAS }, [-0.04, 2.3, 0]); [-1.6, 1.6].forEach(z => boards.add(box(0.14, 1.2, 0.14), DK, [0, 0.6, z])); const boardGeo = boards.build(), boardMat = surfaceMaterial({ dust: 0.5 });
  const targets = [[-52, 262], [-30, 300], [-14, 246], [6, 286], [22, 330], [36, 256], [54, 296], [-6, 352], [-40, 372], [44, 380]].map(([x, z]) => { const m = named('target', new THREE.Mesh(boardGeo, boardMat)), y = groundY(x, z); m.position.set(x, y, z); m.rotation.y = -Math.PI / 2; m.scale.setScalar(1.35); m.receiveShadow = true; group.add(m); return { m, x, y, z, down: 0 }; });
  const shells = [], shellGeo = new THREE.SphereGeometry(0.16, 8, 6).scale(9, 1, 1), shellMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 4.5, 1.2), fog: false }); let hits = 0;
  function fire(b, mine, spread = 0) {
    const from = V(), d = V(); b.model.muzzle(from, d); d.x += R(spread); d.y += R(spread * 0.4); d.normalize();
    if (mine) {   // the shell goes to the dot in the middle of the view, allowing for its drop
      camera.getWorldDirection(tmp2); let D = 170, best = 0.995; for (const g of targets) { tmp.set(g.x, g.y + 2.5, g.z).sub(eye); const l = tmp.length(), c = tmp.dot(tmp2) / l; if (!g.down && c > best) { best = c; D = l; } }
      tmp.copy(eye).addScaledVector(tmp2, D).sub(from); tmp.y += 3.5 * (D / 230) ** 2; tmp.normalize(); if (tmp.dot(d) > 0.98) d.copy(tmp);
    }
    fx.shot(from, d); b.model.recoil = 1; b.model.moving = true; sound.boom(mine ? 2 : far(from), mine ? 1.25 : 1);
    const m = new THREE.Mesh(shellGeo, shellMat); m.position.copy(from); m.layers.enable(LAYER.GLOW); m.quaternion.setFromUnitVectors(tmp.set(1, 0, 0), d); group.add(m); shells.push({ m, v: d.multiplyScalar(230), t: 0, mine });
  }
  function shellsTick(dt) {
    for (let i = shells.length - 1; i >= 0; i--) {
      const s = shells[i], p = s.m.position, z0 = p.z, x0 = p.x, y0 = p.y; s.t += dt; s.v.y -= 7 * dt; p.addScaledVector(s.v, dt); let boom = null;
      for (const g of targets) if (!g.down && z0 < g.z && p.z >= g.z) { const k = (g.z - z0) / (p.z - z0), x = lerp(x0, p.x, k), y = lerp(y0, p.y, k); if (Math.abs(x - g.x) < 3.4 && y > g.y - 0.5 && y < g.y + 5.4) { g.down = 9; boom = V(g.x, g.y + 2, g.z - 0.5); if (s.mine) { hits++; tell(`TARGET HIT · ${Math.round(Math.hypot(g.x - eye.x, g.z - eye.z))} m`, `${hits} hit${hits > 1 ? 's' : ''} so far`); sound.good(); duty('hits', hits); } } }
      if (!boom && p.y < groundY(p.x, p.z)) boom = V(p.x, groundY(p.x, p.z), p.z);
      if (boom || s.t > 5) { if (boom) { fx.explosion(boom, 1.15); sound.boom(far(boom), 1.1); } group.remove(s.m); shells.splice(i, 1); }
    }
    for (const g of targets) if (g.down > 0) { g.down = Math.max(0, g.down - dt); g.m.rotation.z = -1.45 * (g.down > 8.6 ? (9 - g.down) / 0.4 : Math.min(1, g.down / 0.8)); }
  }
  function gunnersTick(dt) { for (const b of gunners) { b.wait -= dt * (salvo > 0 ? 6 : 1); if (b.wait < 1.6 && !b.aimed) { b.aimed = true; b.model.goal.turret = R(0.24); b.model.goal.gun = 0.004 + Math.random() * 0.03; } if (b.wait <= 0) { b.wait = 7 + Math.random() * 9; b.aimed = false; fire(b, false, 0.012); } } salvo = Math.max(0, salvo - dt); }
  let salvo = 0;

  // ---------- driving ----------
  let driver = null, reload = 0;
  function drive(b) {
    if (b.model.goal.pack || b.model.state.pack > 0.05) { tell('POWER PACK IS OUT', 'Put the engine back in before you drive.'); sound.bad(); return false; }
    if (guest?.b === b) { guest.e.gone = true; guest = null; pool[b.model.type] = null; }
    b.model.setEngineRunning(true); b.model.goal.lights = base.night > 0.5 || base.indoors > 0.5 ? 1 : 0; b.model.goal.turret = 0; b.model.goal.gun = 0; b.v = 0; b.turn = 0; driver = { b, far: 0 }; if (b.home) base.setObstacle(b.home[0], b.home[1], null); sound.motor(1.2); seat(eye); return true;
  }
  function seat(out) { const b = driver.b, [x, y, z] = SEAT[b.model.type]; b.model.root.updateMatrixWorld(true); return b.model.root.localToWorld(out.set(x, y, z)); }
  /** One step at the wheel. stick: x turn, y forward. look: direction of the gaze; the turret follows it. */
  function driveTick(dt, stick, look) {
    const b = driver.b, t = b.model.type, top = TOP[t] * (groundY(b.x, b.z) > 0.5 ? 0.8 : 1), want = stick.y >= 0 ? stick.y * top : stick.y * 4.5; b.v += clamp(want - b.v, -(Math.abs(want) < Math.abs(b.v) ? 9 : 4.5) * dt, 4.5 * dt);
    b.turn += (-stick.x * (t === 'MBT' ? 0.75 : clamp(Math.abs(b.v) / 5, 0, 0.62)) * (b.v < -0.3 ? -1 : 1) - b.turn) * (1 - Math.exp(-dt * 5)); const da = b.turn * dt; b.a += da;
    const c = Math.cos(b.a), s = -Math.sin(b.a), x0 = b.x, z0 = b.z; b.x += c * b.v * dt; b.z += s * b.v * dt; let bump = false;
    for (const f of [2.3, -2.3]) { const p = { x: b.x + c * f, z: b.z + s * f }, q = { ...p }; if (push(p, b.hw, b)) { b.x += p.x - q.x; b.z += p.z - q.z; bump = true; } }
    b.x = clamp(b.x, -230, 230); b.z = clamp(b.z, -150, 415); if (bump && Math.abs(b.v) > 1.5) { sound.clunk(); b.v *= 0.35; } driver.far += Math.hypot(b.x - x0, b.z - z0); if (driver.far > 150) duty('drive');
    settle(b); b.model.shake = Math.abs(b.v); addYaw(da);
    const inPool = b.x > POOL[0] - 1 && b.x < POOL[2] + 1 && b.z > POOL[1] - 2 && b.z < POOL[3] + 2; if (Math.abs(b.v) > 1.2 && Math.random() < dt * (inPool ? 40 : 9)) { const sd = Math.random() < 0.5 ? -1 : 1; tmp.set(b.x - c * 3 * Math.sign(b.v) - s * sd * 1.5, b.model.root.position.y + 0.2, b.z - s * 3 * Math.sign(b.v) + c * sd * 1.5); if (inPool) { fx.foam(tmp, tmp2.set(R(0.4), 0.6, R(0.4))); if (Math.random() < 0.1) sound.foam(); } else if (Math.abs(b.x) > 48 || Math.abs(b.z) > 30) fx.dust(tmp, 0.9); }
    if (b.model.nodes.turret) { const yaw = Math.atan2(-look.z, look.x), g = b.model.goal, st = b.model.state; g.turret = st.turret + clamp(wrapA(yaw - b.a - st.turret), -0.9, 0.9); st.turret = wrapA(st.turret) === st.turret ? st.turret : wrapA(st.turret); g.gun = clamp(Math.asin(clamp(look.y, -1, 1)) - b.model.root.rotation.z * Math.cos(st.turret) - 0.02, -0.1, 0.3); }
    reload = Math.max(0, reload - dt); seat(eye); eye.y += 0.012 * Math.abs(b.v) / top * Math.sin(fxTime * 23); sound.loop('mine', 'engine', 0.32, 0.8 + Math.abs(b.v) / top + Math.abs(b.turn) * 0.3);
  }
  function shoot() {
    const b = driver?.b; if (!b) return; if (b.model.type !== 'MBT') { sound.tick(); tell('NO MAIN GUN', 'Only the Bastion tanks can fire. Back button: step out.'); return; }
    b.model.muzzle(tmp, dir); if (b.z < 150 || dir.z < 0.35) { sound.bad(); tell('WEAPON SAFE', 'Fire only from the range line, straight ahead past the ring road.'); return; }
    if (reload > 0) { sound.tick(); return; } reload = 2.2; fire(b, true);
  }
  function stepOut() { const b = driver.b; driver = null; b.v = 0; b.model.setEngineRunning(false); b.model.goal.turret = 0; b.model.goal.gun = 0; b.model.goal.lights = 0; settle(b); sound.loop('mine', 'engine', 0); sound.clunk(); const c = Math.cos(b.a), s = -Math.sin(b.a), p = { x: b.x + s * (b.hw + 1.5), z: b.z - c * (b.hw + 1.5) }; push(p, 0.4); eye.set(p.x, groundY(p.x, p.z) + 1.65, p.z); if (b.home && Math.hypot(b.x - b.home[0], b.z - b.home[1]) < 2) b.model.root.updateMatrixWorld(true); return b; }

  // ---------- helicopter ----------
  const hb = new Batch(); hb.add(new THREE.SphereGeometry(1, 20, 14).scale(3.1, 1.25, 1.2), P, [0.6, 1.9, 0]); hb.add(new THREE.SphereGeometry(1, 18, 12).scale(1.6, 0.95, 1.06), GL, [2.4, 2.12, 0]); hb.add(cyl(0.2, 0.62, 5.6, 12, 'x').rotateY(0), P, [-4.6, 2.2, 0]); hb.add(box(1.1, 1.9, 0.12), P, [-7.2, 2.95, 0], [0, 0, 0.35]); hb.add(box(0.9, 0.08, 2.5), P, [-6.5, 2.3, 0]); hb.add(new THREE.SphereGeometry(1, 14, 8).scale(1.7, 0.5, 0.62), P, [-0.1, 3.05, 0]); hb.add(cyl(0.09, 0.14, 0.8, 8), DK, [0, 3.65, 0]);
  [-1, 1].forEach(s => { hb.add(cyl(0.06, 0.06, 4.4, 8, 'x'), DK, [0.5, 0.1, s * 1.15]); [1.6, -0.6].forEach(x => hb.add(cyl(0.045, 0.045, 1.15, 6), DK, [x, 0.6, s * 1.0], [s * -0.28, 0, 0])); hb.add(box(1.5, 1.1, 0.06), DK, [0.1, 1.95, s * 1.16]); hb.add(cyl(0.2, 0.2, 1.5, 12, 'x'), DK, [0.2, 1.05, s * 1.5]); hb.add(cyl(0.16, 0.16, 0.6, 10, 'x'), DK, [-1.4, 3.05, s * 0.45]); });
  const heli = named('heli', solidMesh(hb)), rb2 = new Batch(); for (let i = 0; i < 4; i++) rb2.add(box(5.6, 0.05, 0.3).translate(2.9, 0, 0), DK, [0, 0, 0], [0, i * Math.PI / 2, 0]); rb2.add(cyl(0.25, 0.25, 0.2, 10), DK); const rotor = named('rotor', solidMesh(rb2)); rotor.position.set(0, 4.05, 0); heli.add(rotor);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(5.7, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x2a2a22, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide })); disc.position.y = 4.06; heli.add(disc);
  const tb2 = new Batch(); for (let i = 0; i < 3; i++) tb2.add(box(1.1, 0.1, 0.03).translate(0.55, 0, 0), DK, [0, 0, 0], [0, 0, i * 2.094]); const tail = named('tail', solidMesh(tb2)); tail.position.set(-7.3, 3.3, 0.2); heli.add(tail); heli.rotation.order = 'YZX'; heli.position.set(PAD.x, 0, PAD.z); heli.rotation.y = -2.2; group.add(heli);
  const route = new THREE.CatmullRomCurve3([[62, 0, 78], [62.5, 13, 80], [56, 25, 106], [2, 31, 158], [-64, 36, 176], [-126, 40, 100], [-128, 42, 0], [-60, 40, -82], [46, 40, -78], [122, 38, -12], [108, 28, 56], [80, 15, 76], [63, 7, 78], [62, 0, 78]].map(p => V(...p)), false, 'centripetal'); route.arcLengthDivisions = 400;
  //   three states: parked; `auto` flies the round of the base; otherwise whoever is on board flies it. Getting out always works, at once.
  const fly = { t: 0, on: false, ride: false, auto: true, spin: 0, len: 58, v: V(), air: 0, stick: { x: 0, y: 0 }, look: V(0, 0, 1), join: V() }; let heliYaw = -2.2;
  const parkHeli = () => { heli.position.set(PAD.x, 0, PAD.z); heliYaw = -2.2; heli.rotation.set(0, heliYaw, 0); fly.v.set(0, 0, 0); fly.join.set(0, 0, 0); };
  const onPad = () => Math.hypot(heli.position.x - PAD.x, heli.position.z - PAD.z) < 3 && heli.position.y < 1;
  /** Lowest height at a place: ground, or the top of the building that stands there. */
  function heliFloor(x, z) { let y = groundY(x, z); if (Math.abs(x) < HALL.x + 6 && Math.abs(z) < HALL.z + 6) y = HALL.h + 2.5; for (const [x0, x1, z0, z1, top] of base.blocks) if (x > x0 - 6 && x < x1 + 6 && z > z0 - 6 && z < z1 + 6) y = Math.max(y, top + 1); return y; }
  function heliStart() { if (fly.on || !onPad()) return false; parkHeli(); Object.assign(fly, { on: true, auto: true, ride: false, t: -4.5 }); tell('HELICOPTER TAKING OFF', 'From the helipad in the yard.'); return true; }
  /** Climb in. Nothing happens until the stick is pushed or the tour is asked for. */
  function board(tour = false) { if (fly.ride) return; if (far(heli.position) > 15 || (fly.on && heli.position.y > 1)) parkHeli(); Object.assign(fly, { on: true, ride: true, auto: tour, t: -2, air: 0 }); fly.v.set(0, 0, 0); sound.clunk(); tell('HELICOPTER', tour ? 'A flight round the base. Back button: get out.' : 'Stick forward: fly where you look. Trigger: guided tour. Back: get out.', 7); }
  /** The trigger on board: guided tour or your own hands on the stick. */
  function swapPilot() {
    if (!fly.ride) return; sound.tick(); fly.auto = !fly.auto; fly.v.set(0, 0, 0); if (!fly.auto) return tell('YOU HAVE CONTROL', 'Stick forward: fly where you look. Look up to climb, down to land.');
    let best = 0, bd = 1e9; if (heli.position.y > 2) for (let i = 0; i <= 90; i++) { route.getPointAt(ease(i / 100), tmp); const d = tmp.distanceTo(heli.position); if (d < bd) { bd = d; best = i / 100; } }
    fly.t = best > 0 ? best * fly.len : -1.5; route.getPointAt(ease(best), tmp); fly.join.copy(heli.position).sub(tmp); tell('GUIDED TOUR', 'Trigger: fly it yourself. Back: get out.');
  }
  /** Out of the helicopter at once. In the air you are set down at the pad; where it has landed, you step out beside it. */
  function leave() {
    if (!fly.ride) return; const p = heli.position, down = p.y - groundY(p.x, p.z) < 1.2 && heliFloor(p.x, p.z) < 3; if (!down) parkHeli(); if (fly.air > 12) duty('heli'); Object.assign(fly, { on: false, ride: false, auto: true }); heli.rotation.x = heli.rotation.z = 0; heli.position.y = groundY(p.x, p.z);
    const c = Math.cos(heliYaw), s = -Math.sin(heliYaw), q = { x: p.x + c * 1.5 - s * 4.2, z: p.z + s * 1.5 + c * 4.2 }; push(q, 0.42); eye.set(q.x, groundY(q.x, q.z) + 1.65, q.z); sound.clunk();
  }
  function heliTick(dt) {
    fly.spin += ((fly.on ? 1 : 0) - fly.spin) * (1 - Math.exp(-dt * 0.8)); if (fly.spin > 0.01) { rotor.rotation.y += dt * 34 * fly.spin; tail.rotation.z += dt * 60 * fly.spin; disc.material.opacity = 0.32 * fly.spin; }
    const p = heli.position;
    if (fly.on && !fly.auto) {
      const { v, stick, look } = fly, low = heliFloor(p.x, p.z), h = p.y - low, l = Math.hypot(look.x, look.z) || 1, fx2 = look.x / l, fz = look.z / l, free = clamp(h / 7, 0, 1), up2 = Math.abs(look.y) < 0.1 ? 0 : look.y;
      let vy = stick.y > 0.1 ? up2 * 20 * stick.y : 0; if (stick.y > 0.1 && h < 8 && look.y > -0.2) vy = Math.max(vy, 5.5 * fly.spin);
      const k = 1 - Math.exp(-dt * 1.3); v.x += ((fx2 * stick.y * 30 - fz * stick.x * 16) * free - v.x) * k; v.z += ((fz * stick.y * 30 + fx2 * stick.x * 16) * free - v.z) * k; v.y += (vy - v.y) * (1 - Math.exp(-dt * 2.2));
      const ahead = heliFloor(p.x + v.x * 0.9, p.z + v.z * 0.9), slow = p.y < ahead - 1 && ahead > 3 ? 0.15 : 1; p.x = clamp(p.x + v.x * dt * slow, -230, 230); p.z = clamp(p.z + v.z * dt * slow, -150, 415); p.y = Math.min(95, p.y + v.y * dt); if (slow < 1) p.y = Math.min(ahead + 1, p.y + 15 * dt); const under = heliFloor(p.x, p.z); if (p.y < under) { p.y = Math.min(under, p.y + 16 * dt); v.y = Math.max(0, v.y); }
      if (h > 0.4) { fly.air += dt; const d = clamp(wrapA(Math.atan2(-fz, fx2) - heliYaw), -1.1 * dt, 1.1 * dt); heliYaw += d; }
      const c = Math.cos(heliYaw), s = -Math.sin(heliYaw), along = v.x * c + v.z * s, side = -v.x * s + v.z * c; heli.rotation.z = lerp(heli.rotation.z, -clamp(along / 30, -1, 1) * 0.17, dt * 2.5); heli.rotation.x = lerp(heli.rotation.x, clamp(side / 16, -1, 1) * 0.2, dt * 2.5); heli.rotation.y = heliYaw;
    } else if (fly.on) {
      fly.t += dt; const k = clamp(fly.t / fly.len, 0, 1), u = ease(k); if (fly.t > 0) { if (fly.ride) fly.air += dt; route.getPointAt(u, tmp); route.getPointAt(Math.min(1, u + 0.012), tmp2); const dx = tmp2.x - tmp.x, dz = tmp2.z - tmp.z; tmp.add(fly.join.multiplyScalar(Math.exp(-dt * 0.5))); const sp = Math.hypot(tmp.x - p.x, tmp.z - p.z) / Math.max(dt, 1e-3); p.copy(tmp); if (Math.hypot(dx, dz) > 0.5) { const want = Math.atan2(-dz, dx), d = clamp(wrapA(want - heliYaw), -0.7 * dt, 0.7 * dt); heliYaw += d; if (fly.ride) addYaw(d); heli.rotation.x = lerp(heli.rotation.x, clamp((-d / Math.max(dt, 1e-3)) * 0.5, -0.35, 0.35), dt * 2); } heli.rotation.z = lerp(heli.rotation.z, -clamp(sp / 40, 0, 1) * 0.16, dt * 2); heli.rotation.y = heliYaw; }
      if (k >= 1) { p.y = 0; heli.rotation.x = heli.rotation.z = 0; if (fly.ride) { leave(); tell('BACK ON THE GROUND', 'Click the helicopter to fly again.'); } else fly.on = false; }
    }
    if (fly.on && p.y - groundY(p.x, p.z) < 9 && Math.random() < dt * 22 * fly.spin) { const a = Math.random() * 6.28; fx.dust(tmp.set(p.x + Math.cos(a) * 5, groundY(p.x, p.z), p.z + Math.sin(a) * 5), 1.2, Math.cos(a) * 7, Math.sin(a) * 7); }
    if (fly.ride) { heli.updateMatrixWorld(true); heli.localToWorld(fly.auto ? eye.set(0.5, 2.15, 1.75) : eye.set(3.3, 2.05, 0)); }
    sound.loop('heli', 'rotor', fly.spin * Math.min(0.8, 14 / (8 + far(heli.position))) * (fly.ride ? 0.5 : 1));
  }

  // ---------- flypast ----------
  const jb = new Batch(); jb.add(cyl(0.05, 0.75, 5, 12, 'x').rotateY(Math.PI), P, [4.8, 0, 0]); jb.add(cyl(0.75, 0.7, 7.5, 12, 'x'), P, [-1.4, 0, 0]); jb.add(new THREE.SphereGeometry(1, 12, 8).scale(1.4, 0.55, 0.45), GL, [2.4, 0.6, 0]); { const w = new THREE.Shape([[1.6, 0], [-3.6, 5.2], [-4.6, 5.2], [-4.2, 0]].map(p => new THREE.Vector2(...p))); [1, -1].forEach(s => jb.addMatrix(new THREE.ExtrudeGeometry(w, { depth: 0.14, bevelEnabled: false }).rotateX(Math.PI / 2), P, new THREE.Matrix4().makeScale(1, 1, s))); } [-1, 1].forEach(s => jb.add(box(1.8, 1.9, 0.1), P, [-4.3, 1.2, s * 0.7], [s * 0.3, 0, 0.3]));
  const jets = named('jets', new THREE.Group()), jetGeo = jb.build(), jetMat = surfaceMaterial({ dust: 0 }), flame = new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 3.2, 0.9), fog: false }); [[0, 0], [-15, 13], [-15, -13], [-30, 26], [-30, -26]].forEach(([x, z]) => { const j = new THREE.Mesh(jetGeo, jetMat); j.position.set(x, 0, z); j.layers.enable(LAYER.SOLID); jets.add(j); const f = new THREE.Mesh(cyl(0.1, 0.5, 4, 8, 'x'), flame); f.position.set(x - 7, 0, z); f.layers.enable(LAYER.GLOW); jets.add(f); }); jets.visible = false; group.add(jets); let jetT = 0;
  function jetsStart() { if (jetT > 0) return; jetT = 9; jets.visible = true; tell('FLYPAST', 'Look up: five aircraft from behind the hall.'); }
  function jetsTick(dt) { if (jetT <= 0) return; jetT -= dt; const k = 1 - jetT / 9; jets.position.set(eye.x * 0.5 - 20 + 60 * k, 74 + 14 * Math.sin(k * 3), -620 + 1300 * k); jets.rotation.set(0.1 * Math.sin(k * 9), -Math.PI / 2 + 0.04, 0, 'YXZ'); sound.loop('jets', 'fire', 1.1 * Math.min(1, 60 / far(jets.position)) ** 1.3); if (jetT <= 0) { jets.visible = false; sound.loop('jets', 'fire', 0); } }

  // ---------- crew ----------
  const cb = new Batch(), limb = [], SK = { color: 0x7a4f34, rough: 0.8, kind: KIND.CANVAS }, UN = { color: 0x4b5030, rough: 0.95, kind: KIND.CANVAS }, BT = { color: 0x1c1a15, rough: 0.7, kind: KIND.RUBBER }, HL = { color: 0x39402a, rough: 0.6, kind: KIND.PAINT }, body = (g, look, at, l = 0) => { cb.add(g, look, at); limb.push([g.attributes.position.count, l]); };
  const lathe = (pts, sx = 1, n = 10) => { const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), n); g.scale(sx, 1, 1); return g; };
  body(lathe([[0.01, 0.84], [0.16, 0.86], [0.175, 0.96], [0.15, 1.08], [0.185, 1.28], [0.2, 1.4], [0.15, 1.48], [0.065, 1.52], [0.055, 1.6]], 0.68), UN, [0, 0, 0]);   // trunk
  body(lathe([[0.17, 1.12], [0.21, 1.15], [0.215, 1.38], [0.17, 1.43]], 0.78), HL, [0, 0, 0]); body(box(0.1, 0.26, 0.26).translate(-0.17, 0, 0), HL, [0, 1.27, 0]); [-0.09, 0, 0.09].forEach(z => body(box(0.05, 0.1, 0.07), DK, [0.165, 1.19, z])); body(lathe([[0.165, 0.95], [0.172, 0.97], [0.165, 1.0]], 0.72), BT, [0, 0, 0]);
  body(new THREE.SphereGeometry(0.1, 10, 8).scale(1, 1.2, 0.86), SK, [0.015, 1.66, 0]); body(lathe([[0.143, 1.665], [0.15, 1.69], [0.135, 1.76], [0.08, 1.81], [0.001, 1.825]], 1.08, 12), HL, [0, 0, 0]);
  [-1, 1].forEach(s => { body(lathe([[0.05, 0.14], [0.062, 0.3], [0.066, 0.48], [0.085, 0.7], [0.088, 0.92]], 1.05, 8), UN, [0, 0, s * 0.095], s); body(new THREE.CapsuleGeometry(0.05, 0.15, 3, 8).rotateZ(Math.PI / 2), BT, [0.05, 0.05, s * 0.095], s); body(cyl(0.056, 0.06, 0.16, 8), BT, [0, 0.13, s * 0.095], s); body(lathe([[0.034, 0.86], [0.045, 1.05], [0.05, 1.18], [0.064, 1.38], [0.045, 1.455], [0.001, 1.47]], 1, 7), UN, [0, 0, s * 0.235], -2 * s); body(new THREE.SphereGeometry(0.045, 6, 5).scale(1, 1.4, 0.7), SK, [0.01, 0.82, s * 0.235], -2 * s); });
  const crewGeo = cb.build(), la = new Float32Array(crewGeo.attributes.position.count); { let i = 0; limb.forEach(([n, l]) => { la.fill(l, i, i + n); i += n; }); } crewGeo.setAttribute('limb', new THREE.BufferAttribute(la, 1));
  const crewMat = surfaceMaterial({ dust: 0.3 }), hook0 = crewMat.onBeforeCompile; crewMat.onBeforeCompile = s => { hook0(s); s.vertexShader = 'attribute float limb; attribute vec2 walk; uniform float uTime;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
    if (abs(limb) > 0.5) { float py = abs(limb) > 1.5 ? 1.42 : 0.92, a = sin(uTime * 7.4 + walk.x) * sign(limb) * walk.y * 0.52, c = cos(a), n = sin(a), dy = transformed.y - py; transformed.xy = vec2(transformed.x * c - dy * n, py + transformed.x * n + dy * c); }`); }; crewMat.customProgramCacheKey = () => 'ratha-crew';
  const people = []; const walker = (pts, speed = 1.35, off = 0, group2 = 0) => people.push({ pts, speed, s: off, phase: group2 ? 0 : Math.random() * 6, len: pts.reduce((a, p, i) => a + (i ? Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0), side: group2 });
  [[[-44, -7], [44, -7]], [[40, 3], [-40, 3]], [[-32, -24], [-32, 24]], [[32, -8], [32, 22]], [[-16, -24], [-16, 6]], [[16, 5], [16, -24]], [[10, 34], [10, 120]], [[-25, 40], [-100, 44]], [[48, 62], [48, 96]], [[28, 122], [-30, 122]], [[74, 112], [20, 60]], [[-10, 170], [-60, 172]], [[60, 172], [10, 170]], [[-104, 104], [-34, 104]]].forEach((p, i) => walker(p, 1.2 + (i % 4) * 0.12, i * 17));
  for (let i = 0; i < 18; i++) walker([[-22, 46], [-22, 112], [22, 112], [22, 46], [-22, 46]], 1.5, 40 - Math.floor(i / 3) * 1.5, ((i % 3) - 1) * 1.1 || 0.001);
  const still = [[-19.4, -13, 2.6], [-36, -13.2, 0.4], [4.4, -13.6, 2.4], [12, -20, 0.3], [27.4, -12.8, 2.8], [44, -14, 3], [-28.6, 9.6, 0.4], [20.2, 11, 0.2], [29, 15, 3.2], [-44, 11, 0.3], [TOWER.x + 4.8, TOWER.z - 2.6, 1.1, TOWER.y], [58, 92, 1.5], [-4.6, 169, -1.6], [4.6, 169, -1.5]];
  const crew = named('crew', new THREE.InstancedMesh(crewGeo, crewMat, people.length + still.length)), wk = new Float32Array(crew.count * 2); people.forEach((p, i) => wk.set([p.phase, 1], i * 2)); crewGeo.setAttribute('walk', new THREE.InstancedBufferAttribute(wk, 2)); crew.frustumCulled = false; crew.castShadow = crew.receiveShadow = true; crew.layers.enable(LAYER.MIRROR); crew.layers.enable(LAYER.SOLID); group.add(crew); still.forEach(([x, z, a, y = 0], i) => crew.setMatrixAt(people.length + i, M.compose(tmp.set(x, y, z), Q.setFromAxisAngle(up, a), one)));
  function crewTick(dt) {
    people.forEach((p, i) => { const run = scramble > 0 && !p.side ? 2.4 : 1; p.s += p.speed * run * dt; const loop = !!p.side; let s = loop ? p.s % p.len : p.s % (2 * p.len), back = false; if (!loop && s > p.len) { s = 2 * p.len - s; back = true; } let k = 1; while (k < p.pts.length - 1) { const l = Math.hypot(p.pts[k][0] - p.pts[k - 1][0], p.pts[k][1] - p.pts[k - 1][1]); if (s <= l) break; s -= l; k++; } const a = p.pts[k - 1], b = p.pts[k], l = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l; tmp.set(a[0] + ux * s - uz * (p.side || 0), 0, a[1] + uz * s + ux * (p.side || 0)); const dx = tmp.x - eye.x, dz = tmp.z - eye.z, d = Math.hypot(dx, dz); if (d < 1.1 && d > 0.01) { tmp.x = eye.x + (dx / d) * 1.1; tmp.z = eye.z + (dz / d) * 1.1; } crew.setMatrixAt(i, M.compose(tmp, Q.setFromAxisAngle(up, Math.atan2(-uz, ux) + (back ? Math.PI : 0)), one)); }); crew.instanceMatrix.needsUpdate = true;
  }

  // ---------- crane with a tank turret on the hook ----------
  const load = named('load', new THREE.Mesh(shapeOf('MBT').far.turret, surfaceMaterial({ camo: CAMOUFLAGE.MBT }))); load.castShadow = true; load.layers.enable(LAYER.MIRROR); load.layers.enable(LAYER.SOLID); group.add(load); let craneT = 20;
  function craneTick(dt) { craneT += dt; const w = 0.055, x = 34 * Math.sin(craneT * w), z = -2 + 5 * Math.sin(craneT * 0.09), y = 7.6 + 1.4 * Math.sin(craneT * 0.13), sway = 0.02 * Math.sin(craneT * 1.1); base.crane.position.x = x; base.trolley.position.set(x, 0, z); base.ropes.position.set(x, 14.5, z); base.ropes.scale.y = 14.5 - y - 1.35; base.hook.position.set(x + sway, y + 1.15, z); load.position.set(x + sway * 1.5, y, z); load.rotation.set(sway, craneT * 0.05, sway); sound.loop('crane', 'rotor', 0.05 * Math.min(1, 9 / far(load.position))); }

  // ---------- welder ----------
  const weld = V(-26.35, 1.35, 9.4); let weldT = 0;
  function weldTick(dt) { weldT += dt; const d = far(weld); if (d < 60 && weldT % 5 < 3.2 && Math.random() < dt * 14) { fx.sparks(weld, d < 25 ? 6 : 2); if (d < 26) sound.zap(d); } }

  // ---------- drone ----------
  const db = new Batch(); db.add(box(0.34, 0.12, 0.2), DK); db.add(box(0.1, 0.1, 0.1), GL, [0.2, -0.06, 0]); [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([a, b]) => { db.add(cyl(0.015, 0.015, 0.5, 5, 'x'), DK, [a * 0.16, 0.02, b * 0.16], [0, -a * b * 0.785, 0]); db.add(cyl(0.17, 0.17, 0.015, 16), OR, [a * 0.33, 0.07, b * 0.33]); });
  const drone = named('drone', solidMesh(db)), dHome = V(-8.9, 1.12, -28.6); drone.position.copy(dHome); group.add(drone); const eyeGlow = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 1.6, 0.4) })); eyeGlow.layers.enable(LAYER.GLOW); eyeGlow.position.set(0.2, 0.08, 0); drone.add(eyeGlow); let scan = null;
  function scanStart(b) { if (scan) { tell('DRONE IS BUSY', 'It finishes the current scan first.'); return; } if (!b) return; scan = { b, t: 0, from: drone.position.clone() }; tell('DRONE INSPECTION', 'The drone flies round the vehicle and reads its sensors.'); }
  function droneTick(dt) {
    if (!scan) { drone.position.lerp(dHome, 1 - Math.exp(-dt * 0.8)); return sound.loop('drone', 'rotor', drone.position.distanceTo(dHome) > 0.4 ? 0.1 * Math.min(1, 6 / far(drone.position)) : 0); }
    scan.t += dt; const { b, t } = scan, a = t * 0.62, y = 0.4 + 3.1 * (0.5 - 0.5 * Math.cos(t * 0.785)); tmp.set(b.x + Math.cos(a) * 6.4, 1.1 + y, b.z + Math.sin(a) * 6.4); drone.position.lerp(tmp, 1 - Math.exp(-dt * (t < 2 ? 1.6 : 6))); drone.rotation.y = Math.atan2(-(b.z - drone.position.z), b.x - drone.position.x); if (t > 1.6) b.model.setScan(y); sound.loop('drone', 'rotor', 0.16 * Math.min(1, 6 / far(drone.position)));
    if (t > 11) { b.model.setScan(null); scan = null; sound.good(); duty('drone'); onScanned(b); }
  }

  // ---------- engine fire ----------
  const mark = new THREE.Mesh(cyl(0.5, 0.5, 16, 20).translate(0, 8, 0), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, vertexShader: 'varying float vY; void main(){ vY = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'varying float vY; void main(){ gl_FragColor = vec4(vec3(1.0, 0.36, 0.1) * pow(1.0 - vY, 2.0) * 0.55, 1.0); }' })); mark.visible = false; mark.renderOrder = 36; group.add(mark);
  const eb = new Batch(); eb.add(cyl(0.085, 0.085, 0.46, 14), { color: 0xa3170c, rough: 0.3, metal: 0.1, kind: KIND.METAL }, [0, 0.23, 0]); eb.add(new THREE.SphereGeometry(0.085, 12, 6, 0, 6.3, 0, 1.57), { color: 0xa3170c, rough: 0.3, metal: 0.1, kind: KIND.METAL }, [0, 0.46, 0]); eb.add(cyl(0.025, 0.03, 0.1, 8), DK, [0, 0.57, 0]); eb.add(box(0.16, 0.025, 0.03), DK, [0.05, 0.63, 0], [0, 0, 0.2]); eb.add(cyl(0.014, 0.014, 0.3, 6), DK, [0.11, 0.42, 0]); eb.add(cyl(0.028, 0.016, 0.12, 8), DK, [0.11, 0.24, 0]); const ext = named('extinguisher', solidMesh(eb)); ext.visible = false; group.add(ext);
  const blaze = { on: false, b: null, at: V(), hp: 0, t: 0, held: false, spray: 0 };
  function fireStart(b) {
    if (blaze.on || !b) return; const d = b.model.type === 'MBT' ? [-2.3, 1.95, 0] : [2.2, 2.05, 0]; b.model.root.updateMatrixWorld(true); b.model.root.localToWorld(blaze.at.set(...d)); Object.assign(blaze, { on: true, b, hp: 1, t: 0, held: false, spray: 0 });
    const c = Math.cos(b.a), s = -Math.sin(b.a); ext.position.set(b.x + c * 6.6, 0, b.z + s * 6.6); ext.rotation.set(0, 0, 0); ext.scale.setScalar(1.35); ext.visible = true; mark.position.copy(ext.position); mark.visible = true; extActor.off = false; base.setAlarm(true); tell(`ENGINE FIRE · ${b.model.root.name}`, 'Take the red extinguisher at the light beam, aim at the flames, hold the trigger.');
  }
  function fireEnd(byMe) { blaze.on = false; mark.visible = false; ext.visible = false; blaze.held = false; extActor.off = true; base.setAlarm(false); if (byMe) { sound.good(); duty('fire'); tell('FIRE IS OUT', `${Math.round(blaze.t)} seconds. Well done.`); } else tell('FIRE IS OUT', 'The crew put it out. Next time try to be faster.'); }
  function fireTick(dt, trigger) {
    const d = far(blaze.at); sound.loop('siren', 'siren', blaze.on || scramble > 0 ? 0.1 : 0); sound.loop('fire', 'fire', blaze.on ? 0.5 * blaze.hp * Math.min(1, 7 / d) : 0); if (!blaze.on) return; blaze.t += dt;
    if (Math.random() < dt * 34 * blaze.hp) fx.fire(blaze.at, 0.55 + 0.75 * blaze.hp); if (Math.random() < dt * 11) fx.smoke(tmp.copy(blaze.at).setY(blaze.at.y + 0.8), 0.5 + 0.5 * blaze.hp);
    if (blaze.held) {
      camera.getWorldDirection(dir); tmp2.set(-dir.z, 0, dir.x).normalize(); ext.position.copy(eye).addScaledVector(dir, 0.66).addScaledVector(tmp2, 0.27); ext.position.y -= 0.5; ext.rotation.set(0, Math.atan2(-dir.z, dir.x), 0); ext.scale.setScalar(0.6); mark.position.set(blaze.at.x, 0, blaze.at.z); if (trigger) blaze.spray = 0.25; blaze.spray = Math.max(0, blaze.spray - dt);
      if (blaze.spray > 0) { const n = ext.localToWorld(tmp.set(0.14, 0.4, 0)); for (let i = 0; i < 2; i++) if (Math.random() < dt * 40) fx.foam(n, dir); if (Math.random() < dt * 4) sound.foam(); tmp2.copy(blaze.at).sub(eye); const l = tmp2.length(), miss = Math.sqrt(Math.max(0, l * l - tmp2.dot(dir) ** 2)); if (l < 14 && miss < 1.9) blaze.hp -= dt * 0.28; else blaze.hp = Math.min(1, blaze.hp + dt * 0.02); } else blaze.hp = Math.min(1, blaze.hp + dt * 0.03);
      if (blaze.hp <= 0.02) fireEnd(true);
    }
    if (blaze.on && blaze.t > 150) fireEnd(false);
  }

  // ---------- storm, scramble ----------
  let storm = 0, scramble = 0; const later = []; const after = (s, f) => later.push({ s, f });
  function stormTick(dt) { storm = Math.max(0, storm - dt); base.storm += ((storm > 4 ? 0.9 : 0) - base.storm) * (1 - Math.exp(-dt * 0.45)); if (base.storm > 0.05 && Math.random() < dt * 34 * base.storm && base.indoors < 0.7) fx.streak(tmp.set(eye.x - 14 + R(6), eye.y + R(2.5), eye.z + R(14)), 16); sound.loop('wind', 'wind', 0.03 * (1 - base.indoors) + 0.6 * base.storm * (1 - 0.6 * base.indoors)); }
  function scrambleStart() { if (scramble > 0) return; scramble = 34; base.setAlarm(true); tell('SCRAMBLE', 'All crews to their vehicles.'); duty('scramble'); bodies.forEach((b, i) => { if (b.fleet && !b.model.goal.pack && b !== driver?.b) after(1.5 + i * 0.35, () => { b.model.goal.lights = 1; b.model.setEngineRunning(true); }); }); after(5, heliStart); after(9, () => (salvo = 9)); after(15, jetsStart); after(33, () => bodies.forEach(b => { if (b.fleet && b !== driver?.b) { b.model.goal.lights = 0; b.model.setEngineRunning(false); } })); }

  // ---------- things that can be clicked, besides vehicles ----------
  const ghost = new THREE.MeshBasicMaterial({ visible: false });
  function actor(w, h, d, parent, at, label, run) { const m = new THREE.Mesh(box(w, h, d), ghost); m.position.set(...at); parent.add(m); const a = { mesh: m, label, run, off: false }; m.userData.actor = a; actors.push(a); return a; }
  actor(8, 3.6, 3.2, heli, [0, 2, 0], ['Helicopter', 'climb in'], () => board());
  function drop() { if (!blaze.held) return; blaze.held = false; extActor.off = false; ext.position.set(blaze.b.x + (blaze.b.z < 0 ? 2.6 : -2.6), 0, blaze.b.z + (blaze.b.z < 0 ? 6.6 : -6.6)); ext.scale.setScalar(1); ext.rotation.set(0, 0, 0); }
  const extActor = actor(0.8, 1.4, 0.8, ext, [0, 0.35, 0], ['Fire extinguisher', 'take it'], () => { blaze.held = true; extActor.off = true; sound.take(); tell('AIM AT THE FLAMES', 'Hold the trigger to spray. Stay within 12 metres.'); }); extActor.off = true;
  actor(1.2, 0.8, 1, drone, [0, 0, 0], ['Inspection drone', 'scan the nearest vehicle'], () => scanStart(nearestFleet()));
  const kb = new Batch(), lamps = []; const post = (x, z, a, label, run) => { kb.add(cyl(0.05, 0.05, 1, 8), DK, [x, 0.5, z]); kb.add(cyl(0.24, 0.28, 0.06, 14), DK, [x, 0.03, z]); kb.add(box(0.44, 0.3, 0.08), OR, [x, 1.12, z], [-0.5, a, 0]); lamps.push([x, 1.2, z]); base.blocks.push([x - 0.2, x + 0.2, z - 0.2, z + 0.2, 1.4]); actor(0.8, 1.5, 0.8, group, [x, 0.85, z], label, run); };
  post(-18.6, 28.4, Math.PI, ['Scramble alarm', 'sound it'], scrambleStart); post(18.6, 28.4, Math.PI, ['Flypast radio', 'call the aircraft'], jetsStart); post(TOWER.x - 1.4, TOWER.z - 4.4, 0, ['Control tower', 'take the lift to the top'], () => api.climb()); post(-10, 172, Math.PI, ['Range control', 'order a salvo'], () => { salvo = 9; tell('SALVO', 'All guns are firing.'); }); post(-3.4, -26.2, 0, ['Drone control', 'scan the nearest vehicle'], () => scanStart(nearestFleet())); post(3.4, -26.2, 0, ['Fire drill', 'start an engine fire'], () => fireStart(nearestFleet()));
  const posts = named('posts', solidMesh(kb)); group.add(posts); { const g = new THREE.SphereGeometry(0.07, 10, 8), q = new Batch(); lamps.forEach(p => q.add(g, { color: 0xffffff }, p)); const m = new THREE.Mesh(q.build(), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 1.7, 0.4) })); m.layers.enable(LAYER.GLOW); group.add(m); }
  const nearestFleet = () => { let best = null, bd = 1e9; for (const b of bodies) { if (!b.fleet || b === driver?.b) continue; const d = Math.hypot(b.x - eye.x, b.z - eye.z); if (d < bd) { bd = d; best = b; } } return best; };
  const rangeTank = place(new RealVehicle('MBT', { name: 'BASTION-R', hullNo: 'RANGE 1' }), 0, RANGE.z, -Math.PI / 2); rangeTank.driveOnly = true;

  // ---------- the base by itself: something happens every half minute or so ----------
  let quiet = 24, turnNo = 0, fxTime = 0; const PLAN = ['jets', 'heli', 'fire', 'salvo', 'storm', 'jets', 'heli', 'scramble'];
  const run = { jets: jetsStart, heli: heliStart, fire: () => fireStart(nearestFleet()), salvo: () => { salvo = 9; tell('SALVO ON THE RANGE', 'Four tanks firing, straight ahead of the hall.'); }, storm: () => { storm = 26; tell('DUST STORM', 'Visibility is dropping. It passes in half a minute.'); duty('storm'); }, scramble: scrambleStart };
  const api = {
    group, bodies, actors, targets, place, settle, push, run, fly, blaze, drive, driveTick, shoot, stepOut, drop, scanStart, nearestFleet, heli, board, swapPilot, leave, climb: () => {}, get driver() { return driver?.b || null; }, get speed() { return Math.abs(driver?.b.v || 0) * 3.6; }, get reload() { return reload; }, get busy() { return blaze.on || scramble > 0; },
    /** Vehicles that are close enough to be used now. */
    near: () => bodies.filter(b => !b.off && b.model.near && b.model.zones.length && b !== driver?.b),
    update(dt, { live, trigger }) {
      fxTime += dt; if (scramble > 0) { scramble -= dt; if (scramble <= 0 && !blaze.on) base.setAlarm(false); } for (let i = later.length - 1; i >= 0; i--) if ((later[i].s -= dt) <= 0) later.splice(i, 1)[0].f();
      guests(); if ((rowT -= dt) <= 0 || guest?.e !== rowGuest) { sortRows(); rowT = 0.3; rowGuest = guest?.e; } convoyTick(dt); gunnersTick(dt); shellsTick(dt); heliTick(dt); jetsTick(dt); crewTick(dt); craneTick(dt); weldTick(dt); droneTick(dt); fireTick(dt, trigger); stormTick(dt);
      let moved = false; for (const b of bodies) { if (b.off) continue; b.model.update(dt, eye); const d = Math.abs(b.x - eye.x) + Math.abs(b.z - eye.z); if (b.model.changed && d < 40) moved = true; if (b.model.engine && d < 70 && Math.random() < dt * 9) { const e = EXHAUST[b.model.type]; fx.exhaust(b.model.root.localToWorld(tmp.set(...e))); } }
      if (moved || (far(load.position) < 30) || fly.on && far(heli.position) < 45) base.shadows();
      const run2 = bodies.find(b => b.model.engine && b !== driver?.b); sound.loop('idle', 'engine', run2 ? 0.26 * Math.min(1, 6 / Math.max(1, Math.hypot(run2.x - eye.x, run2.z - eye.z))) : 0, 0.9);
      if (live && !blaze.on && scramble <= 0) { quiet -= dt; if (quiet <= 0) { quiet = 34 + Math.random() * 22; const e = PLAN[turnNo++ % PLAN.length]; if (!(e === 'fire' && (base.indoors < 0.4 || driver)) && !(e === 'storm' && base.indoors > 0.6)) run[e](); } }
      if (base.night > 0.5 !== wasNight) { wasNight = base.night > 0.5; bodies.forEach(b => { if (!b.fleet) b.model.goal.lights = wasNight || convoy.includes(b) ? 1 : 0; }); }
    },
  };
  let wasNight = false, rowT = 0, rowGuest;
  return api;
}
