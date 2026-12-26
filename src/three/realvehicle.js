// RATHA: the vehicles as they appear in the VR hangar.
// Starts from the same procedural model as the digital twin (same part names), adds the detail that is only seen up close
// and merges it: a closed vehicle is about eight draw calls instead of several hundred, so a phone can draw it twice per frame.
//
// What can be done with it: turn the turret, raise the gun, open the hatch, switch the lights, run the engine, and lift the
// power pack out onto a stand, where every part can be taken in the hand.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { VehicleModel, stencilTexture } from './vehicle.js';
import { Batch, KIND, bakeOcclusion, dressGeometry, surfaceMaterial, thinMaterial } from './surfaces.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const CAMO = { MBT: [0x5b4a2c, 0x3f4528], APC: [0x2f3520, 0x23221b], TRK: [0x3d4527, 0x2c2a1f] };

// ---------- small shapes for detail ----------
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const rbox = (w, h, d, r = 0.02) => new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
const cyl = (r1, r2, h, n = 16, axis = 'y') => { const g = new THREE.CylinderGeometry(r1, r2, h, n); if (axis === 'x') g.rotateZ(Math.PI / 2); if (axis === 'z') g.rotateX(Math.PI / 2); return g; };
const tube = (pts, r, seg = 24, sides = 6) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => V(...p))), seg, r, sides, false);
const ring = (r, t, axis = 'y', a = 6, b = 20) => { const g = new THREE.TorusGeometry(r, t, a, b); if (axis === 'y') g.rotateX(Math.PI / 2); if (axis === 'x') g.rotateY(Math.PI / 2); return g; };
function roadWheel(r, w) {   // dished steel disc with a rubber tyre
  const p = [[0.05, w * 0.5], [r * 0.28, w * 0.5], [r * 0.34, w * 0.3], [r * 0.62, w * 0.22], [r * 0.74, w * 0.46], [r * 0.8, w * 0.46]].reverse().map(a => new THREE.Vector2(...a));
  return new THREE.LatheGeometry(p, 24).rotateX(Math.PI / 2);
}
const tyre = (r, w) => new THREE.LatheGeometry([[r * 0.78, -w / 2], [r * 0.97, -w / 2], [r, -w * 0.38], [r, w * 0.38], [r * 0.97, w / 2], [r * 0.78, w / 2]].map(a => new THREE.Vector2(...a)), 28).rotateX(Math.PI / 2);

function kindOf(m, comp) {
  const c = m.color.getHex();
  if (m.map) return KIND.FINS;
  if (m.metalness >= 0.45 && m.roughness <= 0.2) return KIND.GLASS;
  if (m.roughness >= 0.9 && m.color.r + m.color.g + m.color.b < 0.12) return KIND.RUBBER;
  if (comp === 'hull') return m.side === THREE.DoubleSide ? KIND.CANVAS : KIND.PAINT;
  if (c === 0x4d5330 || c === 0x6b5d3c || c === 0x6e7447 || c === 0x7c8352) return KIND.PAINT;
  return KIND.METAL;
}

// ---------- shared shapes: every vehicle of a type uses the same geometry ----------
const BUILT = new Map();
function build(type) {
  if (BUILT.has(type)) return BUILT.get(type);
  const src = new VehicleModel(type); src.root.updateMatrixWorld(true);
  const out = { colors: { paint: src.mats.hull[0].color.getHex(), dark: src.mats.hull[1].color.getHex() }, geos: {}, place: {}, cloth: [], decals: [], parts: [], lamps: { front: [], rear: [] } };
  const B = { hull: new Batch(), turret: new Batch(), gun: new Batch(), hatch: new Batch(), deckL: new Batch(), deckR: new Batch(), running: new Batch() }, far = { body: new Batch(), turret: new Batch() };
  const rig = src.root.getObjectByName('rcws') || src.turret || null, gunRig = src.root.getObjectByName('gun') || null;
  const pivot = { turret: rig ? rig.getWorldPosition(V(0, 0, 0)) : V(0, 0, 0), gun: gunRig ? gunRig.getWorldPosition(V(0, 0, 0)) : V(0, 0, 0) };
  const inside = (o, g) => { for (let p = o; p; p = p.parent) if (p === g) return true; return false; };
  const rel = new THREE.Matrix4(), partItems = new Map(), size = V(0, 0, 0), mid = V(0, 0, 0);
  // the distant version: the same shapes with the roundings and fine curves taken off
  const plain = g => {
    g.computeBoundingBox(); g.boundingBox.getSize(size); g.boundingBox.getCenter(mid); const tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
    if (Math.max(size.x, size.y, size.z) < 0.16) return null; if (/Torus|Tube/.test(g.type)) return null; if (tris < 90 || /Extrude/.test(g.type)) return g;
    const n = g.type === 'LatheGeometry' ? new THREE.CylinderGeometry(size.y / 2, size.y / 2, size.z, 14).rotateX(Math.PI / 2) : /Cylinder/.test(g.type) ? g : new THREE.BoxGeometry(size.x, size.y, size.z); return n === g ? g : n.translate(mid.x, mid.y, mid.z);
  };
  src.root.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh || !o.userData.comp) return;
    const comp = o.userData.comp, m = o.material, look = { color: m.color.getHex(), rough: m.roughness, metal: m.metalness, kind: kindOf(m, comp) };
    if (look.kind === KIND.FINS) Object.assign(look, { color: 0x474b48, metal: 0.65, rough: 0.42 });
    if (comp !== 'hull' && comp !== 'running') { const id = o.userData.part; if (!partItems.has(id)) partItems.set(id, { comp, items: [] }); partItems.get(id).items.push({ geo: o.geometry, look, m: o.matrixWorld.clone() }); return; }
    const onTurret = rig && inside(o, rig), f = plain(o.geometry);
    if (f) { rel.identity(); if (onTurret) rel.makeTranslation(-pivot.turret.x, -pivot.turret.y, -pivot.turret.z); far[onTurret ? 'turret' : 'body'].addMatrix(f, look, rel.clone().multiply(o.matrixWorld)); }
    if (look.kind === KIND.CANVAS) { out.cloth.push({ geo: dressGeometry(o.geometry.clone(), { color: 0x6f6a45, rough: 0.95, kind: KIND.CANVAS }), m: o.matrixWorld.clone() }); return; }
    if (comp === 'running' && type === 'MBT' && o.parent.name === 'rw') return;          // replaced by better wheels
    const which = gunRig && inside(o, gunRig) ? 'gun' : onTurret ? 'turret' : comp === 'running' ? 'running' : 'hull', p = pivotOf(pivot, which);
    B[which].addMatrix(o.geometry, look, rel.makeTranslation(-p.x, -p.y, -p.z).multiply(o.matrixWorld));
  });
  if (type === 'MBT') both(s => {   // tracks of the distant version: one closed belt
    const pts = [[-3.6, 0.6], [-3.1, 0.12], [2.6, 0.12], [3.55, 0.75], [3.2, 1.22], [-3.3, 1.28]], belt = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), g = new THREE.ExtrudeGeometry(belt, { depth: 0.6, bevelEnabled: false }); g.translate(0, 0, s * 1.5 - 0.3);
    far.body.add(g, { color: 0x2c2b27, rough: 0.8, metal: 0.4, kind: KIND.METAL });
  });
  ({ MBT: dressTank, APC: dressCarrier, TRK: dressTruck })[type](B, out.lamps, out.colors);
  // geometry, then ambient occlusion over all of it together
  Object.assign(out.place, { hull: V(0, 0, 0), running: V(0, 0, 0), turret: pivot.turret, gun: pivot.gun, hatch: B.hatch.pivot || V(0, 0, 0), deckL: B.deckL.pivot || V(0, 0, 0), deckR: B.deckR.pivot || V(0, 0, 0) });
  const shade = (batches, at, opts) => {
    const g = {}; for (const [k, b] of Object.entries(batches)) { if (b.empty) continue; g[k] = b.build(); const p = at(k); g[k].translate(p.x, p.y, p.z); g[k].computeBoundingBox(); }
    bakeOcclusion(Object.values(g), opts); for (const [k, x] of Object.entries(g)) { const p = at(k); x.translate(-p.x, -p.y, -p.z); x.computeBoundingBox(); x.computeBoundingSphere(); } return g;
  };
  out.geos = shade(B, k => out.place[k]); out.far = shade(far, k => (k === 'turret' ? pivot.turret : pivotOf(pivot, 'none')), { cell: 0.2 });
  out.decals = src.decals.map(d => ({ geo: d.geometry.clone(), m: d.matrixWorld.clone() }));
  // power pack: one shape per serviceable part, with its origin in the middle so it turns nicely in the hand
  const h = out.packHome = src.pp.position.clone(), packGeos = [], reach = new THREE.Box3();
  for (const [id, { comp, items }] of partItems) { const b = new Batch(); items.forEach(it => b.addMatrix(it.geo, it.look, new THREE.Matrix4().makeTranslation(-h.x, -h.y, -h.z).multiply(it.m))); const geo = b.build(); packGeos.push(geo); out.parts.push({ id, comp, geo }); }
  bakeOcclusion(packGeos, { cell: 0.07, reach: 0.5, ground: false });
  for (const p of out.parts) { reach.union(p.geo.boundingBox); p.home = p.geo.boundingBox.getCenter(V(0, 0, 0)); p.geo.translate(-p.home.x, -p.home.y, -p.home.z); p.geo.computeBoundingBox(); p.geo.computeBoundingSphere(); }
  out.packFloor = reach.min.y;
  // lamps and their light cones, merged
  const lamp = [], cone = [];
  for (const [end, color, power] of [['front', 0xffe9bd, 1], ['rear', 0xff2a12, 0.36]]) for (const [x, y, z, r] of out.lamps[end]) { const g = new THREE.CircleGeometry(r, 16); g.rotateY(end === 'front' ? Math.PI / 2 : -Math.PI / 2); g.translate(x, y, z); lamp.push([g, new THREE.Color(color).multiplyScalar(power)]); if (end === 'front') { const c = new THREE.CylinderGeometry(r * 0.8, 1.5, 9, 16, 1, true); c.translate(0, -4.5, 0); c.rotateZ(Math.PI / 2 - 0.08); c.translate(x, y, z); cone.push(c); } }
  out.lampGeo = joinPlain(lamp.map(l => l[0]), lamp.map(l => l[1])); out.coneGeo = joinPlain(cone);
  src.root.traverse(o => o.geometry?.dispose()); BUILT.set(type, out); return out;
}
/** The shared shapes of a type (for instanced copies). */
export const shapeOf = type => build(type);
export const CAMOUFLAGE = CAMO;
/** Joins simple shapes (position, normal, uv) into one, with an optional colour each. */
export function joinPlain(list, colors) {
  const g = new THREE.BufferGeometry(), P = [], N = [], U = [], C = [], I = []; let v = 0;
  list.forEach((x, k) => { const n = x.attributes.position.count; P.push(...x.attributes.position.array); N.push(...x.attributes.normal.array); U.push(...x.attributes.uv.array); if (colors) for (let i = 0; i < n; i++) C.push(colors[k].r, colors[k].g, colors[k].b); for (let i = 0; i < x.index.count; i++) I.push(x.index.getX(i) + v); v += n; });
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); if (colors) g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I); return g;
}

export const LAYER = { GLOW: 2, SOLID: 3, MIRROR: 4 };
const hidden = new THREE.MeshBasicMaterial({ visible: false });

/** One vehicle. `x` is forward, `y` up, `z` to the right. Far away it is drawn as two simple shapes. */
export class RealVehicle {
  constructor(type, { name = '', hullNo = '', interactive = true } = {}) {
    const S = this.shape = build(type);
    this.type = type; this.time = Math.random() * 9; this.interactive = interactive;
    this.root = new THREE.Group(); this.root.name = name || type;
    this.mat = surfaceMaterial({ camo: CAMO[type] });
    this.pickables = []; this.parts = new Map(); this.zones = [];
    this.state = { turret: 0, gun: 0, hatch: 0, lights: 0, pack: 0, explode: 0 };   // now
    this.goal = { ...this.state };                                                      // where it is moving to
    this.engine = false; this.xray = false; this.health = null; this.moving = true; this.near = null; this.shake = 0; this.recoil = 0;

    this.detail = new THREE.Group(); this.simple = new THREE.Group(); this.root.add(this.detail, this.simple); this.nodes = {};
    for (const [k, g] of Object.entries(S.geos)) { const mesh = new THREE.Mesh(g, this.mat); mesh.castShadow = mesh.receiveShadow = true; const n = new THREE.Group(); n.position.copy(S.place[k]); n.add(mesh); n.userData.mesh = mesh; this.nodes[k] = n; this.detail.add(n); }
    const { hull, turret, gun } = this.nodes; if (gun) { gun.position.sub(turret.position); turret.add(gun); gun.userData.x = gun.position.x; }
    S.cloth.forEach(c => { const m = new THREE.Mesh(c.geo, clothMaterial()); m.applyMatrix4(c.m); m.castShadow = m.receiveShadow = true; hull.add(m); });
    if (name) { const map = stencilTexture(name.split('-')[0], hullNo); S.decals.forEach(d => { const m = new THREE.Mesh(d.geo, this.decalMat ||= new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.85, opacity: 0.82, polygonOffset: true, polygonOffsetFactor: -2 })); m.applyMatrix4(d.m); m.receiveShadow = true; hull.add(m); }); }
    this.farBody = new THREE.Mesh(S.far.body, this.mat); this.simple.add(this.farBody);
    if (S.far.turret) { this.farTurret = new THREE.Mesh(S.far.turret, this.mat); this.farTurret.position.copy(S.place.turret); this.simple.add(this.farTurret); }
    this.simple.children.forEach(m => { m.castShadow = m.receiveShadow = true; m.layers.enable(LAYER.SOLID); m.layers.enable(LAYER.MIRROR); });

    this.pack = new THREE.Group(); this.pack.position.copy(S.packHome); this.pack.visible = false; this.root.add(this.pack);
    this.lamp = new THREE.Mesh(S.lampGeo, new THREE.MeshBasicMaterial({ vertexColors: true })); this.lamp.layers.enable(LAYER.GLOW); this.lamp.layers.enable(LAYER.MIRROR); this.root.add(this.lamp);
    this.beam = new THREE.Mesh(S.coneGeo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uA: { value: 0 } },
      vertexShader: 'varying float vT; varying vec3 vN, vE; void main(){ vT = uv.y; vec4 p = modelViewMatrix * vec4(position,1.0); vN = normalMatrix * normal; vE = -p.xyz; gl_Position = projectionMatrix * p; }',
      fragmentShader: 'uniform float uA; varying float vT; varying vec3 vN, vE; void main(){ float f = abs(dot(normalize(vN), normalize(vE))); gl_FragColor = vec4(vec3(1.0,0.86,0.6) * uA * pow(vT, 2.2) * f * f * 0.5, 1.0); }',
    })); this.beam.visible = false; this.beam.renderOrder = 40; this.root.add(this.beam);
    if (interactive) this.buildZones();
    this.setNear(false);
  }

  setNear(on) { if (on === this.near) return; this.near = on; this.detail.visible = on; this.simple.children.forEach(m => (on ? m.layers.disable(0) : m.layers.enable(0))); this.moving = true; }

  /** The parts of the power pack are only made when somebody wants to see them. */
  makeParts() {
    if (this.parts.size) return;
    for (const p of this.shape.parts) { const mesh = new THREE.Mesh(p.geo, surfaceMaterial({ dust: 0.25 })); mesh.userData = { comp: p.comp, part: p.id, home: p.home }; mesh.castShadow = mesh.receiveShadow = true; mesh.position.copy(p.home); this.pack.add(mesh); this.parts.set(p.id, mesh); this.pickables.push(mesh); }
    this.setHeat(this.health);
  }

  /** Invisible simple boxes that say what is being pointed at; testing the real surfaces would be too slow on a phone. */
  buildZones() {
    const zone = (id, node, b, comp = 'hull') => {
      const s = b.getSize(V(0, 0, 0)), m = new THREE.Mesh(new THREE.BoxGeometry(s.x, s.y, s.z), hidden); b.getCenter(m.position);
      m.userData = { comp, part: comp === 'hull' ? 'hull' : 'running.wheels', zone: id }; node.add(m); this.zones.push(m); this.pickables.push(m); return m;
    };
    const { hull, turret, gun, running } = this.nodes, bb = n => n.userData.mesh.geometry.boundingBox;
    const h = bb(hull), z = Math.min(1.3, h.max.z), deckAtRear = this.type === 'MBT', mid = deckAtRear ? -1.2 : 1.1, top = this.type === 'TRK' ? 3.1 : 2.1;
    const front = new THREE.Box3(V(mid, 0.5, -z), V(h.max.x, top, z)), rear = new THREE.Box3(V(Math.max(-4.2, h.min.x), 0.5, -z), V(mid, top, z));
    zone(deckAtRear ? 'drive' : 'deck', hull, front); zone(deckAtRear ? 'deck' : 'drive', hull, rear);
    if (turret) { const t = bb(turret).clone(); t.max.y = Math.min(t.max.y, 1.35); zone('turret', turret, t); }
    if (gun) { const g = bb(gun).clone(); g.min.y -= 0.08; g.max.y += 0.08; g.min.z -= 0.08; g.max.z += 0.08; g.min.x = 0.35; zone('gun', gun, g); }
    const r = bb(running); [[r.min.z, -0.95], [0.95, r.max.z]].forEach(([a, b]) => zone('running', running, new THREE.Box3(V(r.min.x, 0, a), V(r.max.x, r.max.y, b)), 'running'));
  }

  // ---------- what the visitor can do ----------
  zoneLabel(id) {
    const g = this.goal;
    return {
      turret: [this.type === 'APC' ? 'Weapon station' : 'Turret', 'turn it'], gun: ['Main gun', g.gun ? 'lower it' : 'raise it'],
      drive: [this.type === 'TRK' ? 'Cab' : 'Crew hatch', 'climb in and drive'], deck: ['Engine deck', g.pack ? 'put the power pack back' : 'lift the power pack out'], running: ['Running gear', 'inspect'],
    }[id];
  }
  use(id) {
    const g = this.goal;
    if (id === 'turret') g.turret = g.turret === 0 ? -0.55 : g.turret === -0.55 ? -1.1 : 0;   // towards the free side
    else if (id === 'gun') g.gun = g.gun ? 0 : 0.24;
    else if (id === 'deck') this.setPack(!g.pack);
    else return false;
    return true;
  }
  setPack(out) { if (out) this.makeParts(); this.goal.pack = out ? 1 : 0; if (!out) this.goal.explode = 0; }
  get explodeTarget() { return this.goal.explode; }
  setExplode(on) { this.goal.explode = on ? 1 : 0; if (on) this.setPack(true); }
  setXray(on) {
    if (on) this.makeParts(); this.xray = on; const m = this.mat;
    m.transparent = on; m.opacity = on ? 0.13 : 1; m.depthWrite = !on; m.needsUpdate = true; this.moving = true;
    this.detail.traverse(o => { if (o.isMesh && o.material === m) o.castShadow = !on; });
  }
  setEngineRunning(on) { this.engine = on; }

  /** Colours parts by health (0 to 1); null shows the real surfaces. */
  setHeat(health) {
    this.health = health;
    const tint = (m, h) => { const t = m.userData.own.uTint.value; if (h == null) t.set(0, 0, 0, 0); else { const c = new THREE.Color(h >= 0.75 ? 0x4f8a3c : h >= 0.45 ? 0xd99a1e : 0xc0392b); t.set(c.r, c.g, c.b, h >= 0.75 ? 0.35 : 0.75); } };
    for (const p of this.parts.values()) tint(p.material, health ? health[p.userData.comp] : null);
  }
  /** Moves a part of the power pack away from its place, or back (`out` false), as the repair steps ask for. */
  movePart(id, dir, dist, out = true) { this.makeParts(); const p = this.parts.get(id); if (!p) return; const a = p.userData.away ||= { dir: V(0, 1, 0), dist: 0, k: 0, goal: 0 }; a.dir.set(...dir).normalize(); a.dist = dist; a.goal = out ? 1 : 0; this.moving = true; }
  resetParts() { for (const p of this.parts.values()) if (p.userData.away) p.userData.away.goal = 0; }
  highlight(ids) { const on = new Set((ids || []).filter(Boolean)); for (const p of this.parts.values()) p.userData.hot = on.has(p.userData.part) || on.has(p.userData.comp); }
  /** A line of light sweeping over the vehicle at this height; null switches it off. */
  setScan(y) { this.mat.userData.own.uScan.value = y == null ? -99 : y; for (const p of this.parts.values()) p.material.userData.own.uScan.value = y == null ? -99 : y; }
  /** Where the muzzle is and which way it points, in the world. */
  muzzle(at, dir) { const t = this.nodes.gun || this.nodes.turret; this.root.updateMatrixWorld(true); t.localToWorld(at.set(4.85, 0.14, 0)); dir.set(1, 0.03, 0).transformDirection(t.matrixWorld); }

  update(dt, eye) {
    this.time += dt;
    if (eye) { const d2 = (eye.x - this.root.position.x) ** 2 + (eye.z - this.root.position.z) ** 2; this.setNear(this.state.pack > 0.01 || this.xray || d2 < (this.near ? 19 : 17) ** 2); }
    const s = this.state, g = this.goal; let moving = false;
    const go = (k, speed) => { const d = g[k] - s[k]; if (Math.abs(d) < 1e-4) return; const step = Math.sign(d) * Math.min(Math.abs(d), speed * dt); s[k] += step; moving = true; };
    go('turret', 0.42); go('gun', 0.16); go('hatch', 1.1); go('lights', 6); go('explode', 0.9); go('pack', 0.3);
    const { turret, gun, hatch, deckL, deckR, hull } = this.nodes, ease = k => k * k * (3 - 2 * k), part = (k, a, b) => ease(THREE.MathUtils.clamp((k - a) / (b - a), 0, 1));
    if (turret) { turret.rotation.y = s.turret; this.farTurret.rotation.y = s.turret; }
    if (gun) { gun.rotation.z = s.gun; this.recoil = Math.max(0, this.recoil - dt * 1.6); gun.position.x = gun.userData.x - 0.45 * this.recoil * this.recoil; }
    this.lamp.material.color.setScalar(0.16 + 5.8 * s.lights); this.beam.visible = s.lights > 0.02; this.beam.material.uniforms.uA.value = s.lights;
    if (this.near) {
      if (hatch) hatch.rotation.z = 1.75 * ease(s.hatch);
      const open = part(s.pack, 0, 0.2); if (deckL) { deckL.rotation.x = -1.9 * open; deckR.rotation.x = 1.9 * open; }   // the deck opens for the power pack
      hull.position.y = this.engine ? Math.sin(this.time * 74) * 0.0022 : 0;
    }
    this.pack.visible = s.pack > 0.05 || this.xray;
    if (this.pack.visible) {   // up, sideways, and down onto its stand
      const up = part(s.pack, 0.15, 0.5), over = part(s.pack, 0.45, 0.85), down = part(s.pack, 0.8, 1), rest = 0.72 - this.shape.packFloor, h = this.shape.packHome, L = THREE.MathUtils.lerp;
      this.pack.position.set(L(h.x, -1.4, over), L(L(h.y, 3.5, up), rest, down), L(h.z, -4.5, over));
      for (const p of this.parts.values()) { const a = p.userData.away; if (a && a.k !== a.goal) { a.k = a.goal > a.k ? Math.min(a.goal, a.k + dt * 1.4) : Math.max(a.goal, a.k - dt * 1.4); this.moving = true; } }
      if (moving || this.moving) for (const p of this.parts.values()) if (!p.userData.held) { const o = p.userData.home, a = p.userData.away; p.position.set(o.x * (1 + 0.75 * s.explode), o.y * (1 + 0.75 * s.explode) + 0.25 * s.explode, o.z * (1 + 0.75 * s.explode)); if (a?.k) p.position.addScaledVector(a.dir, a.dist * ease(a.k)); }
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 5);
      for (const p of this.parts.values()) { const e = p.material.emissive; if (p.userData.hot) e.setRGB(0.55 * pulse, 0.2 * pulse, 0.05 * pulse); else if (e.r) e.setRGB(0, 0, 0); }
    }
    this.changed = moving || this.moving; this.moving = false;
  }

  /** Frees what belongs to this one vehicle; the shapes are shared by all of its type and stay. */
  dispose() { this.root.removeFromParent(); const seen = new Set(); this.root.traverse(o => { if (o.isMesh && o.material !== hidden && o.material !== cloth) seen.add(o.material); }); seen.forEach(m => { m.map?.dispose(); m.dispose(); }); this.zones.forEach(z => z.geometry.dispose()); }
}
let cloth = null; const clothMaterial = () => (cloth ||= thinMaterial());
const pivotOf = (p, k) => p[k] || p.zero || (p.zero = V(0, 0, 0));

// ---------- detail ----------
const STEEL = { color: 0x5d5f58, rough: 0.5, metal: 0.75, kind: KIND.METAL }, DARKSTEEL = { color: 0x2b2c28, rough: 0.55, metal: 0.6, kind: KIND.METAL }, RUBBER = { color: 0x191a18, rough: 0.92, metal: 0, kind: KIND.RUBBER };
const GLASS = { color: 0x0d1a1c, rough: 0.08, metal: 0.4, kind: KIND.GLASS }, WOOD = { color: 0x6b4f2c, rough: 0.8, kind: KIND.METAL }, CLOTH = { color: 0x4e4b31, rough: 1, kind: KIND.CANVAS };
const both = f => [1, -1].forEach(f);

function bolts(b, from, to, n, normalAxis, look = DARKSTEEL) {
  const g = cyl(0.018, 0.02, 0.022, 6, normalAxis);
  for (let i = 0; i < n; i++) { const t = n === 1 ? 0.5 : i / (n - 1); b.add(g, look, from.map((a, k) => a + (to[k] - a) * t)); }
}
function jerrycan(b, at, rot) { const L = { color: 0x4a5230, rough: 0.75, metal: 0.1, kind: KIND.PAINT }; b.add(rbox(0.32, 0.44, 0.16, 0.03), L, at, rot); b.add(cyl(0.035, 0.035, 0.05, 10), DARKSTEEL, [at[0] + 0.1, at[1] + 0.24, at[2]], rot); b.add(tube([[at[0] - 0.1, at[1] + 0.22, at[2]], [at[0] - 0.05, at[1] + 0.29, at[2]], [at[0] + 0.03, at[1] + 0.22, at[2]]], 0.012, 8), DARKSTEEL); }
function towHook(b, at, axis) { b.add(ring(0.09, 0.028, axis, 6, 16), STEEL, at); b.add(box(0.12, 0.08, 0.1), DARKSTEEL, at); }

function dressTank(B, lamps, C) {
  const P = { color: C.paint, rough: 0.8, metal: 0.05, kind: KIND.PAINT }, D = { ...P, color: C.dark }, { hull, turret, gun, running } = B;
  // --- glacis: explosive-reactive armour tiles, tow hooks, headlamps with guards, fenders ---
  const slope = -0.411, on = (t, z, up) => [2.0 + 1.7 * t + up * 0.4, 1.76 - 0.74 * t + up * 0.92, z];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 5; c++) { if (r === 0 && c === 2) continue; hull.add(rbox(0.46, 0.09, 0.4, 0.015), P, on(0.17 + r * 0.28, (c - 2) * 0.43, 0.08), [0, 0, slope]); bolts(hull, on(0.17 + r * 0.28, (c - 2) * 0.43 - 0.14, 0.13), on(0.17 + r * 0.28, (c - 2) * 0.43 + 0.14, 0.13), 2, 'y'); }
  both(s => {
    towHook(hull, [3.5, 0.78, s * 0.6], 'z'); towHook(hull, [-3.72, 0.8, s * 0.7], 'z');
    hull.add(cyl(0.13, 0.13, 0.14, 18, 'x'), D, [3.18, 1.5, s * 1.18]); lamps.front.push([3.262, 1.5, s * 1.18, 0.105]);
    hull.add(tube([[3.1, 1.32, s * 1.02], [3.36, 1.34, s * 1.02], [3.38, 1.5, s * 1.04], [3.34, 1.68, s * 1.18], [3.38, 1.5, s * 1.32], [3.36, 1.34, s * 1.34], [3.1, 1.32, s * 1.34]], 0.014, 30), DARKSTEEL);
    hull.add(rbox(0.75, 0.05, 0.64), P, [3.62, 1.52, s * 1.5], [0, 0, -0.55]); hull.add(rbox(0.03, 0.32, 0.6), RUBBER, [3.93, 1.2, s * 1.5]);
    hull.add(rbox(0.5, 0.05, 0.64), P, [-3.85, 1.55, s * 1.5], [0, 0, 0.5]);
    // side skirts: hinged plates with bolts and grab handles
    for (let i = 0; i < 6; i++) { const x = -2.1 + i * 1.03; bolts(hull, [x, 1.56, s * 1.885], [x + 0.72, 1.56, s * 1.885], 4, 'z'); bolts(hull, [x, 1.1, s * 1.885], [x + 0.72, 1.1, s * 1.885], 3, 'z'); hull.add(tube([[x + 0.24, 1.36, s * 1.875], [x + 0.26, 1.36, s * 1.925], [x + 0.46, 1.36, s * 1.925], [x + 0.48, 1.36, s * 1.875]], 0.011, 10), DARKSTEEL); hull.add(rbox(0.94, 0.06, 0.05, 0.01), RUBBER, [x + 0.36, 0.99, s * 1.84]); }
    // fender stowage: boxes with latches, tow cable, tools
    hull.add(rbox(1.1, 0.3, 0.5, 0.03), P, [1.5, 1.9, s * 1.5]); hull.add(rbox(1.12, 0.05, 0.52, 0.015), D, [1.5, 2.06, s * 1.5]); [-0.3, 0.3].forEach(x => hull.add(box(0.07, 0.12, 0.03), DARKSTEEL, [1.5 + x, 1.99, s * 1.765]));
    lamps.rear.push([-3.745, 1.45, s * 1.02, 0.05]); hull.add(cyl(0.065, 0.065, 0.06, 12, 'x'), DARKSTEEL, [-3.71, 1.45, s * 1.02]);
    hull.add(rbox(0.1, 0.36, 0.72, 0.02), D, [-3.72, 1.12, s * 0.5]); for (let i = 0; i < 6; i++) hull.add(box(0.05, 0.018, 0.66), DARKSTEEL, [-3.79, 0.98 + i * 0.055, s * 0.5], [0, 0, 0.5]);
  });
  hull.add(tube([[0.8, 1.79, 1.42], [0.2, 1.8, 1.72], [-0.9, 1.79, 1.7], [-1.7, 1.8, 1.72], [-2.0, 1.84, 1.6]], 0.024, 40, 7), STEEL);
  hull.add(tube([[0.8, 1.79, -1.42], [0.0, 1.8, -1.72], [-1.9, 1.8, -1.7]], 0.024, 30, 7), STEEL); both(s => hull.add(ring(0.06, 0.02, 'y', 6, 14), STEEL, [0.86, 1.79, s * 1.38]));
  hull.add(cyl(0.017, 0.017, 1.15, 8, 'x'), WOOD, [-0.5, 1.8, 1.3]); hull.add(rbox(0.26, 0.02, 0.2), DARKSTEEL, [-1.2, 1.8, 1.3]); hull.add(cyl(0.017, 0.017, 0.8, 8, 'x'), WOOD, [-0.55, 1.8, -1.3]); hull.add(rbox(0.08, 0.1, 0.2), DARKSTEEL, [-0.98, 1.81, -1.3]);
  // --- driver: ring, periscopes, and a hatch that swings open ---
  hull.add(cyl(0.38, 0.4, 0.05, 28), D, [1.62, 1.79, 0]); [-0.24, 0, 0.24].forEach(z => { hull.add(rbox(0.16, 0.13, 0.19), D, [2.02, 1.84, z], [0, -z * 0.8, 0]); hull.add(box(0.02, 0.07, 0.14), GLASS, [2.105, 1.85, z], [0, -z * 0.8, 0]); });
  B.hatch.pivot = V(1.24, 1.84, 0); B.hatch.add(cyl(0.34, 0.35, 0.06, 28), P, [0.38, 0, 0]); B.hatch.add(tube([[0.3, 0.03, -0.1], [0.3, 0.09, -0.08], [0.3, 0.09, 0.08], [0.3, 0.03, 0.1]], 0.012, 8), DARKSTEEL); B.hatch.add(cyl(0.03, 0.03, 0.26, 10, 'z'), DARKSTEEL, [0.02, 0, 0]);
  // --- engine deck: two louvred doors hinged along the sides ---
  hull.add(rbox(2.05, 0.06, 0.1), D, [-2.3, 1.8, 1.02]); hull.add(rbox(2.05, 0.06, 0.1), D, [-2.3, 1.8, -1.02]);
  for (const [name, s] of [['deckL', 1], ['deckR', -1]]) {
    const b = B[name]; b.pivot = V(-2.3, 1.82, s * 0.98);
    b.add(rbox(2.0, 0.05, 0.95, 0.012), P, [0, 0, -s * 0.48]);
    for (let g = 0; g < 2; g++) { b.add(box(0.84, 0.012, 0.74), DARKSTEEL, [-0.48 + g * 0.96, 0.028, -s * 0.48]); for (let i = 0; i < 11; i++) b.add(box(0.035, 0.05, 0.74), D, [-0.86 + g * 0.96 + i * 0.076, 0.045, -s * 0.48], [0, 0, 0.6]); }
    bolts(b, [-0.95, 0.03, -s * 0.05], [0.95, 0.03, -s * 0.05], 8, 'y'); b.add(tube([[0, 0.02, -s * 0.8], [0.02, 0.08, -s * 0.8], [0.18, 0.08, -s * 0.8], [0.2, 0.02, -s * 0.8]], 0.012, 8), DARKSTEEL);
  }
  // --- turret: armour tiles, cupola with vision blocks, sight, basket ---
  both(s => {
    for (let r = 0; r < 2; r++) for (let i = 0; i < 4; i++) turret.add(rbox(0.42, 0.27, 0.13, 0.015), P, [1.12 - i * 0.46, 0.2 + r * 0.3, s * (1.25 + i * 0.04)], [0, s * -0.08, 0]);
    turret.add(rbox(0.14, 0.27, 0.36, 0.015), P, [1.58, 0.2, s * 0.86], [0, s * 0.35, 0]); turret.add(rbox(0.14, 0.27, 0.36, 0.015), P, [1.58, 0.5, s * 0.86], [0, s * 0.35, 0]);
    bolts(turret, [1.2, 0.72, s * 1.02], [-0.5, 0.79, s * 1.15], 9, 'y');
    for (let i = 0; i < 3; i++) turret.add(rbox(0.16, 0.05, 0.56, 0.01), { ...STEEL, color: 0x3a3a34 }, [-1.0 - i * 0.2, 0.38, s * 1.22], [Math.PI / 2, 0, s * -0.12]);
    turret.add(cyl(0.02, 0.02, 0.5, 8), DARKSTEEL, [-1.0, 0.98, s * 0.9]);
  });
  turret.add(cyl(0.4, 0.42, 0.12, 28), D, [-0.4, 0.84, 0.55]); for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; turret.add(rbox(0.1, 0.1, 0.15, 0.015), D, [-0.4 + Math.cos(a) * 0.36, 0.96, 0.55 + Math.sin(a) * 0.36], [0, -a, 0]); turret.add(box(0.015, 0.055, 0.11), GLASS, [-0.4 + Math.cos(a) * 0.415, 0.965, 0.55 + Math.sin(a) * 0.415], [0, -a, 0]); }
  turret.add(cyl(0.27, 0.28, 0.05, 24), P, [-0.4, 1.035, 0.55]); turret.add(cyl(0.3, 0.32, 0.06, 24), P, [-0.35, 0.82, -0.5]); turret.add(ring(0.31, 0.015, 'y'), DARKSTEEL, [-0.35, 0.86, -0.5]);
  turret.add(rbox(0.42, 0.3, 0.42, 0.03), P, [0.75, 0.95, 0.35]); turret.add(box(0.015, 0.17, 0.27), GLASS, [0.965, 0.96, 0.35]); turret.add(rbox(0.3, 0.05, 0.46), D, [0.86, 1.115, 0.35]);
  turret.add(cyl(0.34, 0.34, 0.78, 22, 'z'), D, [1.72, 0.4, 0]); [-0.34, 0.34].forEach(z => turret.add(ring(0.33, 0.02, 'z', 6, 24), DARKSTEEL, [1.72, 0.4, z]));
  const rail = y => turret.add(tube([[-1.9, y, 1.12], [-2.75, y, 1.1], [-2.85, y, 1.0], [-2.85, y, -1.0], [-2.75, y, -1.1], [-1.9, y, -1.12]], 0.016, 60), DARKSTEEL); [0.12, 0.38, 0.62].forEach(rail);
  for (let i = 0; i < 9; i++) turret.add(cyl(0.012, 0.012, 0.52, 6), DARKSTEEL, [-2.85, 0.37, -1 + i * 0.25]); both(s => [-2.2, -2.5].forEach(x => turret.add(cyl(0.012, 0.012, 0.52, 6), DARKSTEEL, [x, 0.37, s * 1.11])));
  turret.add(new THREE.CapsuleGeometry(0.13, 1.1, 4, 12).rotateX(Math.PI / 2), CLOTH, [-2.66, 0.25, 0.3]); turret.add(new THREE.CapsuleGeometry(0.11, 0.8, 4, 12).rotateX(Math.PI / 2), { ...CLOTH, color: 0x5c5236 }, [-2.66, 0.47, -0.1]); jerrycan(turret, [-2.66, 0.34, -0.72], [0, Math.PI / 2, 0]); jerrycan(turret, [-2.66, 0.34, -0.92], [0, Math.PI / 2, 0]); turret.add(rbox(0.36, 0.22, 0.2, 0.02), { ...P, color: 0x46502f }, [-2.62, 0.66, 0.66]);
  // --- gun: thermal sleeve bands, muzzle, bore ---
  const onGun = (g, look, x, y = 0) => gun.add(g, look, [x, y + x * 0.03, 0], [0, 0, 0.03]);   // the barrel points up a little
  [0.7, 1.35, 2.95, 3.7].forEach(x => onGun(ring(0.112, 0.013, 'x', 6, 20), DARKSTEEL, x)); onGun(cyl(0.125, 0.125, 0.1, 22, 'x'), D, 4.72); onGun(cyl(0.078, 0.078, 0.02, 20, 'x'), { color: 0x020202, rough: 1, kind: KIND.RUBBER }, 4.772); onGun(rbox(0.12, 0.07, 0.09), DARKSTEEL, 4.6, 0.15);
  // --- running gear: dished road wheels and real track links ---
  const w = roadWheel(0.33, 0.13), t = tyre(0.34, 0.13), hub = { ...D, rough: 0.7 };
  const link = new THREE.BoxGeometry(0.115, 0.035, 0.6), pad = new THREE.BoxGeometry(0.075, 0.03, 0.22), horn = new THREE.BoxGeometry(0.04, 0.1, 0.05), pin = cyl(0.016, 0.016, 0.64, 6, 'z'), T = { color: 0x3b3a35, rough: 0.5, metal: 0.7, kind: KIND.METAL };
  both(s => {
    const z = s * 1.5;
    for (let i = 0; i < 7; i++) { const x = 2.45 - i * 0.82; [0.1, -0.1].forEach(o => { running.add(t, RUBBER, [x, 0.52, z + o]); running.add(w, hub, [x, 0.52, z + o], [o > 0 ? 0 : Math.PI, 0, 0]); }); running.add(cyl(0.09, 0.1, 0.3, 14, 'z'), STEEL, [x, 0.52, z]); for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; running.add(cyl(0.014, 0.014, 0.02, 6, 'z'), DARKSTEEL, [x + Math.cos(a) * 0.16, 0.52 + Math.sin(a) * 0.16, z + s * 0.135]); } }
    for (let k = 0; k < 13; k++) { const a = (k / 13) * Math.PI * 2; running.add(box(0.07, 0.08, 0.05), STEEL, [-3.3 + Math.cos(a) * 0.36, 0.92 + Math.sin(a) * 0.36, z + 0.17], [0, 0, a]); running.add(box(0.07, 0.08, 0.05), STEEL, [-3.3 + Math.cos(a) * 0.36, 0.92 + Math.sin(a) * 0.36, z - 0.17], [0, 0, a]); }
    const curve = new THREE.CatmullRomCurve3([[-3.3, 0.55], [-2.9, 0.16], [2.5, 0.16], [3.55, 0.84], [3.0, 1.27], [0, 1.22], [-3.3, 1.3], [-3.7, 0.92]].map(([x, y]) => V(x, y, z)), true, 'catmullrom', 0.12), n = 112, m = new THREE.Matrix4(), q = new THREE.Quaternion(), at = V(0, 0, 0), off = V(0, 0, 0);
    for (let i = 0; i < n; i++) {
      const p = curve.getPointAt(i / n), d = curve.getTangentAt(i / n); q.setFromAxisAngle(V(0, 0, 1), Math.atan2(d.y, d.x));
      const put = (g, look, x, y, zz) => { off.set(x, y, zz).applyQuaternion(q); running.addMatrix(g, look, m.compose(at.copy(p).add(off), q, V(1, 1, 1))); };
      put(link, T, 0, 0, 0); put(pad, RUBBER, 0, -0.03, 0.16); put(pad, RUBBER, 0, -0.03, -0.16); put(horn, T, 0, 0.065, 0); if (i % 2) put(pin, STEEL, 0.06, 0, 0);
    }
  });
}

function lugs(b, x, y, z, r, w) {   // tyre tread and wheel nuts
  const g = box(0.07, 0.05, w * 0.42);
  for (let i = 0; i < 22; i++) { const a = (i / 22) * Math.PI * 2; both(s => b.add(g, RUBBER, [x + Math.cos(a) * r, y + Math.sin(a) * r, z + s * w * 0.22], [0, s * 0.35 * Math.cos(a), a + Math.PI / 2])); }
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; both(s => b.add(cyl(0.018, 0.018, 0.03, 6, 'z'), DARKSTEEL, [x + Math.cos(a) * r * 0.36, y + Math.sin(a) * r * 0.36, z + s * w * 0.36])); }
}

function dressCarrier(B, lamps, C) {
  const P = { color: C.paint, rough: 0.8, metal: 0.05, kind: KIND.PAINT }, D = { ...P, color: C.dark }, { hull, turret, running } = B;
  both(s => {
    [2.6, 1.3, -1.1, -2.4].forEach(x => { lugs(running, x, 0.6, s * 1.38, 0.6, 0.44); });
    hull.add(cyl(0.12, 0.12, 0.12, 18, 'x'), D, [3.62, 1.45, s * 0.95]); lamps.front.push([3.7, 1.45, s * 0.95, 0.1]); lamps.rear.push([-4.05, 1.6, s * 1.0, 0.05]);
    hull.add(tube([[3.5, 1.3, s * 0.8], [3.8, 1.32, s * 0.8], [3.82, 1.45, s * 0.84], [3.78, 1.62, s * 0.95], [3.82, 1.45, s * 1.06], [3.8, 1.32, s * 1.1], [3.5, 1.3, s * 1.1]], 0.014, 26), DARKSTEEL);
    towHook(hull, [3.5, 0.95, s * 0.6], 'z');
    hull.add(rbox(1.0, 0.34, 0.2, 0.03), P, [0.1, 1.12, s * 1.33]); [-0.3, 0.3].forEach(x => hull.add(box(0.06, 0.1, 0.03), DARKSTEEL, [0.1 + x, 1.2, s * 1.44]));
    bolts(hull, [-3.6, 1.5, s * 1.25], [2.6, 1.5, s * 1.25], 26, 'z'); bolts(hull, [-3.6, 0.85, s * 1.23], [2.6, 0.85, s * 1.23], 20, 'z');
    hull.add(tube([[-3.0, 2.12, s * 0.95], [-3.0, 2.2, s * 0.95], [1.0, 2.2, s * 0.95], [1.0, 2.12, s * 0.95]], 0.016, 30), DARKSTEEL);
    [2.6, 1.3, -1.1, -2.4].forEach(x => hull.add(new THREE.TorusGeometry(0.7, 0.035, 6, 20, Math.PI), D, [x, 0.62, s * 1.22]));
  });
  [[-1.4, 0.55], [-1.4, -0.55], [1.6, 0.55]].forEach(([x, z]) => { hull.add(ring(0.3, 0.02, 'y'), DARKSTEEL, [x, 2.12, z]); hull.add(tube([[x - 0.1, 2.12, z], [x - 0.08, 2.18, z], [x + 0.08, 2.18, z], [x + 0.1, 2.12, z]], 0.011, 8), DARKSTEEL); });
  hull.add(tube([[-3.0, 2.08, 0.2], [-2.6, 2.1, 0.5], [-2.0, 2.08, 0.4], [-2.2, 2.1, -0.1], [-2.8, 2.08, -0.1]], 0.022, 40, 7), STEEL); jerrycan(hull, [-3.45, 2.28, -0.4]); jerrycan(hull, [-3.45, 2.28, -0.62]); hull.add(new THREE.CapsuleGeometry(0.13, 0.9, 4, 12).rotateX(Math.PI / 2), CLOTH, [-3.4, 2.2, 0.35]);
  hull.add(rbox(0.05, 0.8, 1.1, 0.02), P, [-4.05, 1.3, 0]); bolts(hull, [-4.09, 0.95, -0.5], [-4.09, 1.65, -0.5], 6, 'x'); bolts(hull, [-4.09, 0.95, 0.5], [-4.09, 1.65, 0.5], 6, 'x'); hull.add(rbox(0.06, 0.05, 0.3), DARKSTEEL, [-4.1, 1.35, 0.25]);
  turret.add(cyl(0.05, 0.05, 0.12, 12, 'x'), DARKSTEEL, [2.1, 0.34, 0.12]); turret.add(rbox(0.5, 0.22, 0.24, 0.02), D, [0.1, 0.3, 0.42]); turret.add(box(0.015, 0.1, 0.14), GLASS, [0.36, 0.62, -0.2]); bolts(turret, [-0.35, 0.52, -0.28], [0.35, 0.52, -0.28], 5, 'y');
}

function dressTruck(B, lamps, C) {
  const P = { color: C.paint, rough: 0.8, metal: 0.05, kind: KIND.PAINT }, D = { ...P, color: C.dark }, { hull, running } = B;
  both(s => {
    [3.3, -2.1].forEach(x => lugs(running, x, 0.62, s * 1.08, 0.62, 0.42));
    lamps.front.push([4.52, 1.92, s * 0.85, 0.09]); lamps.rear.push([-3.5, 1.05, s * 0.95, 0.05]); hull.add(cyl(0.11, 0.11, 0.08, 18, 'x'), DARKSTEEL, [4.47, 1.92, s * 0.85]);
    hull.add(tube([[2.8, 2.5, s * 1.2], [2.95, 2.55, s * 1.45], [2.95, 2.35, s * 1.5]], 0.014, 14), DARKSTEEL); hull.add(rbox(0.05, 0.34, 0.2, 0.015), D, [2.95, 2.42, s * 1.5]); hull.add(box(0.012, 0.28, 0.15), GLASS, [2.92, 2.42, s * 1.5]);
    hull.add(rbox(1.15, 0.95, 0.02), D, [2.1, 1.75, s * 1.2]); hull.add(rbox(0.16, 0.035, 0.05), DARKSTEEL, [1.75, 1.95, s * 1.24]); hull.add(rbox(0.6, 0.05, 0.24), DARKSTEEL, [2.1, 1.05, s * 1.12]);
    hull.add(new THREE.TorusGeometry(0.72, 0.05, 6, 20, Math.PI), D, [3.3, 0.66, s * 1.12]); towHook(hull, [4.66, 0.95, s * 0.6], 'z');
    bolts(hull, [-3.3, 1.75, s * 1.22], [1.0, 1.75, s * 1.22], 18, 'z'); for (let i = 0; i < 6; i++) hull.add(box(0.07, 0.55, 0.04), D, [-3.2 + i * 0.82, 1.52, s * 1.225]);
  });
  jerrycan(hull, [1.15, 1.45, 1.05]); jerrycan(hull, [1.15, 1.45, 0.85]); bolts(hull, [3.1, 2.13, -0.9], [4.3, 2.13, -0.9], 7, 'y'); bolts(hull, [3.1, 2.13, 0.9], [4.3, 2.13, 0.9], 7, 'y');
}
