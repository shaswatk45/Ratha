// RATHA — procedural vehicle models (fictional ATLAS 8×8 APC, BASTION MBT, MULE 4×4 truck).
// Every maintainable component and sub-part is a named, pickable object:
//   mesh.userData = { comp: 'cooling', part: 'cooling.cap' }
// The model supports exploded view, X-ray hull, health heat-map, highlight and part animation.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { COMPONENTS } from '../../shared/catalog.js';

export const PART_LABELS = {
  'engine.block': 'Cylinder block', 'engine.valve_cover_l': 'Valve cover, left bank', 'engine.valve_cover_r': 'Valve cover, right bank', 'engine.oil_pan': 'Engine oil pan',
  'engine.oil_filter': 'Engine oil filter', 'engine.dipstick': 'Engine oil dipstick', 'engine.flywheel_housing': 'Flywheel housing',
  'turbo.turbine_housing': 'Turbine housing (hot side)', 'turbo.compressor_housing': 'Compressor housing', 'turbo.clamp': 'V-band clamp', 'turbo.oil_feed': 'Turbo oil feed line',
  'aircleaner.housing': 'Air cleaner housing', 'aircleaner.cover': 'Air cleaner cover', 'aircleaner.element': 'Primary filter element', 'aircleaner.restriction_gauge': 'Restriction indicator', 'aircleaner.intake_duct': 'Intake duct',
  'fuel.rail': 'Common rail / HP pipes', 'fuel.injectors': 'Fuel injectors ×8', 'fuel.hp_pump': 'High-pressure fuel pump', 'fuel.fuel_filter': 'Fuel filter',
  'cooling.radiator': 'Radiator core', 'cooling.cap': 'Pressure cap', 'cooling.upper_hose': 'Upper radiator hose', 'cooling.lower_hose': 'Lower radiator hose', 'cooling.fan': 'Cooling fan', 'cooling.header_tank': 'Header tank',
  'transmission.bellhousing': 'Bellhousing / torque converter', 'transmission.gearbox': 'Gearbox case', 'transmission.oil_pan_t': 'Transmission sump & drain', 'transmission.filter_t': 'Transmission filter', 'transmission.dipstick_t': 'Transmission dipstick',
  'electrical.battery_1': 'Battery No. 1 (12 V)', 'electrical.battery_2': 'Battery No. 2 (12 V)', 'electrical.terminals': 'Battery terminals', 'electrical.alternator': 'Alternator', 'electrical.master_switch': 'Battery master switch',
  'hydraulics.pump': 'Hydraulic pump', 'hydraulics.accumulator': 'N₂ accumulator', 'hydraulics.reservoir': 'Hydraulic reservoir', 'hydraulics.lines': 'Hydraulic lines',
  'running.wheels': 'Wheels / road wheels', 'running.suspension': 'Suspension units', 'running.tensioner': 'Track tensioner / strut valve',
};
export const COMP_NUM = Object.fromEntries(COMPONENTS.map((c, i) => [c.id, i + 1]));

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const PAINT = { APC: 0x5d6437, MBT: 0xa38c5c, TRK: 0x535d35 };

// ---------- kit ----------
class Kit {
  constructor(model) { this.m = model; }
  mat(comp, color, { rough = 0.78, metal = 0.12, side, map } = {}) {
    const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, side: side || THREE.FrontSide, map: map || null });
    m.userData.base = new THREE.Color(color);
    (this.m.mats[comp] ||= []).push(m);
    return m;
  }
  mesh(geo, mat, { comp, part, pos, rot, scale, edges = true, cast = true, parent } = {}) {
    const me = new THREE.Mesh(geo, mat);
    if (pos) me.position.copy(pos);
    if (rot) me.rotation.set(rot[0] || 0, rot[1] || 0, rot[2] || 0);
    if (scale) me.scale.setScalar(scale);
    me.castShadow = cast; me.receiveShadow = true;
    me.userData.comp = comp; me.userData.part = part || comp;
    if (edges) {
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), this.m.edgeMat);
      e.raycast = () => {}; e.userData.edge = true;
      me.add(e);
    }
    this.m.pickables.push(me);
    (parent || this.m.root).add(me);
    return me;
  }
  box(w, h, d, r = 0.03) { return new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3)); }
  cyl(rt, rb, h, seg = 24, axis = 'y') {
    const g = new THREE.CylinderGeometry(rt, rb, h, seg);
    if (axis === 'x') g.rotateZ(Math.PI / 2);
    if (axis === 'z') g.rotateX(Math.PI / 2);
    return g;
  }
  tube(pts, r = 0.04, seg = 40) { return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), seg, r, 10, false); }
  group(name, parent) { const g = new THREE.Group(); g.name = name; (parent || this.m.root).add(g); return g; }
}

function pleatedCylinder(r, h, pleats = 40) {
  const g = new THREE.CylinderGeometry(r, r, h, pleats * 2, 1, true);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), a = Math.atan2(z, x);
    const k = Math.round(((a + Math.PI) / (2 * Math.PI)) * pleats * 2) % 2 ? 1 : 0.88;
    p.setX(i, Math.cos(a) * r * k); p.setZ(i, Math.sin(a) * r * k);
  }
  g.computeVertexNormals();
  return g;
}

function finTexture() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#34372f'; x.fillRect(0, 0, 64, 256);
  x.strokeStyle = '#6d7060'; x.lineWidth = 1;
  for (let y = 0; y < 256; y += 4) { x.beginPath(); x.moveTo(0, y + .5); x.lineTo(64, y + .5); x.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 3); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function stencilTexture(text, sub) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 160;
  const x = c.getContext('2d');
  x.clearRect(0, 0, 512, 160);
  x.fillStyle = 'rgba(236,230,210,0.92)';
  x.font = '900 96px "Big Shoulders Stencil Display", "Arial Narrow", sans-serif';
  x.textBaseline = 'middle';
  x.fillText(text, 10, 64);
  if (sub) { x.font = '500 30px "IBM Plex Mono", monospace'; x.fillText(sub, 14, 132); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

// ---------- powerpack components (shared by all vehicle types) ----------
function buildPowerpack(k, parent) {
  const G = name => { const g = k.group(name, parent); g.userData.comp = name; return g; };
  const out = {};

  // ENGINE
  const eng = out.engine = G('engine');
  const mBlock = k.mat('engine', 0x3c3f39, { metal: 0.35, rough: 0.6 });
  const mCover = k.mat('engine', 0x6d7266, { metal: 0.3, rough: 0.55 });
  const mPan = k.mat('engine', 0x2f322c, { metal: 0.3 });
  const mFilt = k.mat('engine', 0x8b6d2e, { metal: 0.2 });
  k.mesh(k.box(1.3, 0.55, 0.62), mBlock, { comp: 'engine', part: 'engine.block', parent: eng });
  k.mesh(k.box(1.2, 0.22, 0.3), mBlock, { comp: 'engine', part: 'engine.block', parent: eng, pos: V(0, 0.36, 0.2), rot: [0.5, 0, 0] });
  k.mesh(k.box(1.2, 0.22, 0.3), mBlock, { comp: 'engine', part: 'engine.block', parent: eng, pos: V(0, 0.36, -0.2), rot: [-0.5, 0, 0] });
  k.mesh(k.cyl(0.2, 0.2, 0.08, 28, 'x'), mBlock, { comp: 'engine', part: 'engine.block', parent: eng, pos: V(0.69, -0.04, 0) });
  k.mesh(k.box(1.15, 0.08, 0.24, 0.03), mCover, { comp: 'engine', part: 'engine.valve_cover_l', parent: eng, pos: V(0, 0.5, 0.27), rot: [0.5, 0, 0] });
  k.mesh(k.box(1.15, 0.08, 0.24, 0.03), mCover, { comp: 'engine', part: 'engine.valve_cover_r', parent: eng, pos: V(0, 0.5, -0.27), rot: [-0.5, 0, 0] });
  k.mesh(k.box(1.1, 0.22, 0.5, 0.05), mPan, { comp: 'engine', part: 'engine.oil_pan', parent: eng, pos: V(0, -0.38, 0) });
  k.mesh(k.cyl(0.38, 0.38, 0.18, 32, 'x'), mBlock, { comp: 'engine', part: 'engine.flywheel_housing', parent: eng, pos: V(-0.74, -0.02, 0) });
  k.mesh(k.cyl(0.09, 0.09, 0.24, 20, 'z'), mFilt, { comp: 'engine', part: 'engine.oil_filter', parent: eng, pos: V(0.25, -0.12, 0.42) });
  const dip = k.group('dip', eng); dip.position.set(-0.32, 0.12, 0.36);
  k.mesh(k.cyl(0.012, 0.012, 0.5, 8), mCover, { comp: 'engine', part: 'engine.dipstick', parent: dip, pos: V(0, 0.18, 0), edges: false });
  k.mesh(new THREE.TorusGeometry(0.04, 0.012, 8, 20), k.mat('engine', 0xd99a1e), { comp: 'engine', part: 'engine.dipstick', parent: dip, pos: V(0, 0.46, 0), edges: false });

  // TURBO
  const tur = out.turbo = G('turbo'); tur.position.set(-0.42, 0.66, 0);
  const mHot = k.mat('turbo', 0x6a4a33, { metal: 0.5, rough: 0.5 });
  const mAlu = k.mat('turbo', 0xa2a69d, { metal: 0.6, rough: 0.35 });
  k.mesh(new THREE.TorusGeometry(0.13, 0.07, 14, 28).rotateY(Math.PI / 2), mHot, { comp: 'turbo', part: 'turbo.turbine_housing', parent: tur, pos: V(-0.08, 0, 0) });
  k.mesh(k.cyl(0.08, 0.08, 0.14, 20, 'x'), mHot, { comp: 'turbo', part: 'turbo.turbine_housing', parent: tur, pos: V(-0.12, 0, 0) });
  k.mesh(new THREE.TorusGeometry(0.14, 0.075, 14, 28).rotateY(Math.PI / 2), mAlu, { comp: 'turbo', part: 'turbo.compressor_housing', parent: tur, pos: V(0.1, 0, 0) });
  k.mesh(k.cyl(0.075, 0.085, 0.16, 20, 'x'), mAlu, { comp: 'turbo', part: 'turbo.compressor_housing', parent: tur, pos: V(0.2, 0, 0) });
  k.mesh(new THREE.TorusGeometry(0.1, 0.018, 8, 24).rotateY(Math.PI / 2), k.mat('turbo', 0x8d8f88, { metal: 0.7 }), { comp: 'turbo', part: 'turbo.clamp', parent: tur, pos: V(0.01, 0, 0) });
  k.mesh(k.tube([V(0, -0.08, 0.05), V(0.02, -0.25, 0.18), V(0.1, -0.45, 0.3)], 0.014, 20), k.mat('turbo', 0x2a2a26), { comp: 'turbo', part: 'turbo.oil_feed', parent: tur, edges: false });

  // AIR CLEANER
  const air = out.aircleaner = G('aircleaner'); air.position.set(0.1, 0.5, -0.78);
  const mAir = k.mat('aircleaner', 0x6e7447);
  k.mesh(k.cyl(0.2, 0.2, 0.5, 32), mAir, { comp: 'aircleaner', part: 'aircleaner.housing', parent: air });
  const cover = k.group('cover', air); cover.position.y = 0.29;
  k.mesh(k.cyl(0.215, 0.215, 0.08, 32), k.mat('aircleaner', 0x7c8352), { comp: 'aircleaner', part: 'aircleaner.cover', parent: cover });
  for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + 0.4; k.mesh(k.box(0.04, 0.09, 0.03, 0.01), k.mat('aircleaner', 0x9a9c90, { metal: 0.6 }), { comp: 'aircleaner', part: 'aircleaner.cover', parent: cover, pos: V(Math.cos(a) * 0.22, -0.04, Math.sin(a) * 0.22), rot: [0, -a, 0], edges: false }); }
  k.mesh(pleatedCylinder(0.16, 0.44), k.mat('aircleaner', 0xd8c99a, { side: THREE.DoubleSide, rough: 0.95 }), { comp: 'aircleaner', part: 'aircleaner.element', parent: air, pos: V(0, 0.01, 0), edges: false });
  const gauge = k.group('gauge', air); gauge.position.set(-0.12, 0.12, 0.2);
  k.mesh(k.cyl(0.035, 0.035, 0.08, 16, 'z'), k.mat('aircleaner', 0xd9d4c2), { comp: 'aircleaner', part: 'aircleaner.restriction_gauge', parent: gauge });
  k.mesh(k.cyl(0.037, 0.037, 0.02, 16, 'z'), k.mat('aircleaner', 0xb8352a), { comp: 'aircleaner', part: 'aircleaner.restriction_gauge', parent: gauge, pos: V(0, 0, 0.03), edges: false });
  k.mesh(k.tube([V(0, 0.05, 0.19), V(-0.15, 0.14, 0.5), V(-0.35, 0.18, 0.72), V(-0.3, 0.16, 0.78)], 0.06), k.mat('aircleaner', 0x2b2c27, { rough: 0.9 }), { comp: 'aircleaner', part: 'aircleaner.intake_duct', parent: air, edges: false });

  // FUEL
  const ful = out.fuel = G('fuel');
  const mSteel = k.mat('fuel', 0x9ea29a, { metal: 0.7, rough: 0.35 });
  const mCu = k.mat('fuel', 0xb07a45, { metal: 0.6, rough: 0.4 });
  k.mesh(k.cyl(0.028, 0.028, 1.1, 12, 'x'), mSteel, { comp: 'fuel', part: 'fuel.rail', parent: ful, pos: V(0, 0.52, 0) });
  const inj = k.group('inj', ful);
  [-0.42, -0.14, 0.14, 0.42].forEach(x => [1, -1].forEach(s => {
    k.mesh(k.cyl(0.026, 0.02, 0.17, 12), mCu, { comp: 'fuel', part: 'fuel.injectors', parent: inj, pos: V(x, 0.53, 0.13 * s), rot: [0.5 * s, 0, 0] });
    k.mesh(k.tube([V(x, 0.53, 0), V(x, 0.6, 0.06 * s), V(x, 0.6, 0.12 * s)], 0.008, 8), mSteel, { comp: 'fuel', part: 'fuel.rail', parent: ful, edges: false });
  }));
  k.mesh(k.box(0.22, 0.18, 0.18, 0.03), k.mat('fuel', 0x4b4f47, { metal: 0.4 }), { comp: 'fuel', part: 'fuel.hp_pump', parent: ful, pos: V(0.45, -0.1, -0.42) });
  k.mesh(k.cyl(0.07, 0.07, 0.22, 18), k.mat('fuel', 0x7a7f3a), { comp: 'fuel', part: 'fuel.fuel_filter', parent: ful, pos: V(0.12, -0.06, -0.45) });

  // COOLING
  const clg = out.cooling = G('cooling');
  k.mesh(k.box(0.08, 0.85, 1.0, 0.01), k.mat('cooling', 0xffffff, { map: finTexture(), rough: 0.8, metal: 0.3 }), { comp: 'cooling', part: 'cooling.radiator', parent: clg, pos: V(1.08, 0.12, 0) });
  const mTank = k.mat('cooling', 0x8c7a4e, { metal: 0.45 });
  k.mesh(k.box(0.16, 0.16, 0.72, 0.03), mTank, { comp: 'cooling', part: 'cooling.header_tank', parent: clg, pos: V(1.08, 0.64, 0) });
  k.mesh(k.cyl(0.055, 0.055, 0.06, 18), k.mat('cooling', 0x1f201c), { comp: 'cooling', part: 'cooling.cap', parent: clg, pos: V(1.08, 0.75, 0.2) });
  const mHose = k.mat('cooling', 0x232420, { rough: 0.95 });
  k.mesh(k.tube([V(1.02, 0.5, -0.25), V(0.88, 0.48, -0.2), V(0.72, 0.32, -0.08)], 0.045), mHose, { comp: 'cooling', part: 'cooling.upper_hose', parent: clg, edges: false });
  k.mesh(k.tube([V(1.02, -0.22, 0.28), V(0.85, -0.25, 0.2), V(0.7, -0.15, 0.08)], 0.045), mHose, { comp: 'cooling', part: 'cooling.lower_hose', parent: clg, edges: false });
  const fan = k.group('fan', clg); fan.position.set(0.93, 0.1, 0);
  const mFan = k.mat('cooling', 0x3f423a, { metal: 0.3 });
  k.mesh(k.cyl(0.07, 0.07, 0.08, 16, 'x'), mFan, { comp: 'cooling', part: 'cooling.fan', parent: fan });
  for (let i = 0; i < 7; i++) {
    const b = k.mesh(k.box(0.02, 0.36, 0.1, 0.008), mFan, { comp: 'cooling', part: 'cooling.fan', parent: fan, edges: false });
    b.geometry.translate(0, 0.2, 0); b.rotation.x = (i / 7) * Math.PI * 2; b.rotation.y = 0.35;
  }
  out.fan = fan;

  // TRANSMISSION
  const trn = out.transmission = G('transmission');
  const mTr = k.mat('transmission', 0x575b51, { metal: 0.35, rough: 0.6 });
  k.mesh(k.cyl(0.36, 0.3, 0.3, 32, 'x'), mTr, { comp: 'transmission', part: 'transmission.bellhousing', parent: trn, pos: V(-0.98, -0.02, 0) });
  k.mesh(k.box(0.72, 0.56, 0.6, 0.05), mTr, { comp: 'transmission', part: 'transmission.gearbox', parent: trn, pos: V(-1.48, -0.04, 0) });
  k.mesh(k.cyl(0.12, 0.12, 0.14, 20, 'x'), mTr, { comp: 'transmission', part: 'transmission.gearbox', parent: trn, pos: V(-1.9, -0.06, 0) });
  k.mesh(k.box(0.56, 0.09, 0.5, 0.03), k.mat('transmission', 0x3a3d36), { comp: 'transmission', part: 'transmission.oil_pan_t', parent: trn, pos: V(-1.48, -0.37, 0) });
  k.mesh(k.cyl(0.07, 0.07, 0.18, 18), k.mat('transmission', 0x2f5a8a), { comp: 'transmission', part: 'transmission.filter_t', parent: trn, pos: V(-1.3, -0.5, 0.18) });
  const dt = k.group('dipt', trn); dt.position.set(-1.25, 0.2, 0.28);
  k.mesh(k.cyl(0.012, 0.012, 0.42, 8), mTr, { comp: 'transmission', part: 'transmission.dipstick_t', parent: dt, pos: V(0, 0.12, 0), edges: false });
  k.mesh(new THREE.TorusGeometry(0.035, 0.011, 8, 18), k.mat('transmission', 0xd99a1e), { comp: 'transmission', part: 'transmission.dipstick_t', parent: dt, pos: V(0, 0.36, 0), edges: false });

  // ELECTRICAL
  const elc = out.electrical = G('electrical');
  const mBat = k.mat('electrical', 0x262624, { rough: 0.7 });
  k.mesh(k.box(0.34, 0.26, 0.22, 0.02), mBat, { comp: 'electrical', part: 'electrical.battery_1', parent: elc, pos: V(-0.72, -0.24, 0.9) });
  k.mesh(k.box(0.34, 0.26, 0.22, 0.02), mBat, { comp: 'electrical', part: 'electrical.battery_2', parent: elc, pos: V(-1.12, -0.24, 0.9) });
  const term = k.group('term', elc);
  [[-0.82, 0xb8352a], [-0.62, 0x1e1e1e], [-1.22, 0xb8352a], [-1.02, 0x1e1e1e]].forEach(([x, c]) => k.mesh(k.cyl(0.022, 0.022, 0.05, 10), k.mat('electrical', c), { comp: 'electrical', part: 'electrical.terminals', parent: term, pos: V(x, -0.08, 0.9) }));
  k.mesh(k.tube([V(-0.82, -0.06, 0.9), V(-0.92, 0.02, 0.9), V(-1.02, -0.06, 0.9)], 0.012, 12), k.mat('electrical', 0x1e1e1e), { comp: 'electrical', part: 'electrical.terminals', parent: term, edges: false });
  k.mesh(k.cyl(0.11, 0.11, 0.2, 24, 'x'), k.mat('electrical', 0x9a9d94, { metal: 0.55 }), { comp: 'electrical', part: 'electrical.alternator', parent: elc, pos: V(0.6, 0.16, 0.34) });
  k.mesh(k.cyl(0.07, 0.07, 0.04, 20, 'x'), k.mat('electrical', 0x2a2a26), { comp: 'electrical', part: 'electrical.alternator', parent: elc, pos: V(0.72, 0.16, 0.34) });
  const ms = k.group('master', elc); ms.position.set(-0.92, 0.18, 1.06);
  k.mesh(k.box(0.14, 0.16, 0.05, 0.01), k.mat('electrical', 0xd9d0b5), { comp: 'electrical', part: 'electrical.master_switch', parent: ms });
  k.mesh(k.cyl(0.03, 0.03, 0.06, 14, 'z'), k.mat('electrical', 0xc0392b), { comp: 'electrical', part: 'electrical.master_switch', parent: ms, pos: V(0, 0, 0.05) });

  // HYDRAULICS
  const hyd = out.hydraulics = G('hydraulics');
  k.mesh(k.cyl(0.09, 0.09, 0.26, 20, 'x'), k.mat('hydraulics', 0x4c5a6a, { metal: 0.4 }), { comp: 'hydraulics', part: 'hydraulics.pump', parent: hyd, pos: V(-0.42, -0.22, 0.44) });
  k.mesh(new THREE.CapsuleGeometry(0.1, 0.22, 8, 18), k.mat('hydraulics', 0xc9a227, { metal: 0.3, rough: 0.5 }), { comp: 'hydraulics', part: 'hydraulics.accumulator', parent: hyd, pos: V(-0.55, 0.32, 0.78) });
  k.mesh(k.box(0.26, 0.22, 0.18, 0.03), k.mat('hydraulics', 0x56603a), { comp: 'hydraulics', part: 'hydraulics.reservoir', parent: hyd, pos: V(-0.2, 0.28, 0.8) });
  const mLine = k.mat('hydraulics', 0x1e1f1b, { rough: 0.95 });
  k.mesh(k.tube([V(-0.42, -0.22, 0.54), V(-0.5, 0.0, 0.7), V(-0.55, 0.15, 0.78)], 0.02), mLine, { comp: 'hydraulics', part: 'hydraulics.lines', parent: hyd, edges: false });
  k.mesh(k.tube([V(-0.3, -0.2, 0.5), V(-0.2, 0.05, 0.75), V(-0.2, 0.18, 0.8)], 0.02), mLine, { comp: 'hydraulics', part: 'hydraulics.lines', parent: hyd, edges: false });
  k.mesh(k.tube([V(-0.55, 0.45, 0.78), V(-0.9, 0.6, 0.85), V(-1.6, 0.62, 0.9), V(-2.0, 0.7, 0.6)], 0.02), mLine, { comp: 'hydraulics', part: 'hydraulics.lines', parent: hyd, edges: false });

  return out;
}

const EXPLODE = {
  engine: V(0, -0.05, 0), turbo: V(-0.2, 1.0, 0), aircleaner: V(0.2, 0.6, -1.1), fuel: V(0.2, 1.55, 0.35), cooling: V(1.2, 0.2, 0),
  transmission: V(-1.0, -0.1, 0), electrical: V(-0.2, -0.1, 1.1), hydraulics: V(0, 0.65, 1.0), running: V(0, 0, 0),
};

// ---------- hulls & running gear ----------
function extrudeSide(points, depth, bevel = 0.04) {
  const s = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, steps: 1 });
  g.translate(0, 0, -depth / 2);
  return g;
}

function tireGeometry(r, w) {
  const pts = [];
  const rr = w * 0.32;
  pts.push(new THREE.Vector2(r * 0.55, -w / 2));
  for (let i = 0; i <= 8; i++) { const a = -Math.PI / 2 + (i / 8) * (Math.PI / 2); pts.push(new THREE.Vector2(r - rr + Math.cos(a) * rr, -w / 2 + rr + Math.sin(a) * rr)); }
  for (let i = 0; i <= 8; i++) { const a = (i / 8) * (Math.PI / 2); pts.push(new THREE.Vector2(r - rr + Math.cos(a) * rr, w / 2 - rr + Math.sin(a) * rr)); }
  pts.push(new THREE.Vector2(r * 0.55, w / 2));
  const g = new THREE.LatheGeometry(pts, 36);
  g.rotateX(Math.PI / 2);
  return g;
}

function wheel(k, parent, x, y, z, r, w, side) {
  const g = k.group('wheel', parent); g.position.set(x, y, z);
  k.mesh(tireGeometry(r, w), k.mat('running', 0x232420, { rough: 0.95 }), { comp: 'running', part: 'running.wheels', parent: g, edges: false });
  k.mesh(k.cyl(r * 0.55, r * 0.55, w * 0.7, 24, 'z'), k.mat('running', 0x4d5330, { metal: 0.2 }), { comp: 'running', part: 'running.wheels', parent: g });
  k.mesh(k.cyl(r * 0.18, r * 0.22, w * 0.82, 16, 'z'), k.mat('running', 0x8a8d84, { metal: 0.6 }), { comp: 'running', part: 'running.wheels', parent: g, pos: V(0, 0, side * 0.02) });
  // tread lugs as edge-lines ring
  const ring = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.CylinderGeometry(r * 0.995, r * 0.995, w * 0.7, 18, 1, true).rotateX(Math.PI / 2), 1), k.m.edgeMat);
  ring.raycast = () => {}; g.add(ring);
  return g;
}

function buildAPC(k, M) {
  const paint = k.mat('hull', PAINT.APC, { rough: 0.85 });
  const dark = k.mat('hull', 0x3f4425, { rough: 0.85 });
  const hull = M.hull;
  k.mesh(extrudeSide([[-3.9, 0.62], [2.9, 0.62], [3.85, 1.18], [3.35, 1.86], [2.15, 2.04], [-3.82, 2.04], [-3.95, 1.86], [-3.95, 0.78]], 2.36), paint, { comp: 'hull', part: 'hull', parent: hull });
  // sloped side armour & belly
  [1, -1].forEach(s => {
    k.mesh(k.box(6.9, 0.55, 0.12, 0.02), paint, { comp: 'hull', part: 'hull', parent: hull, pos: V(-0.4, 1.74, s * 1.3), rot: [s * 0.42, 0, 0] });
    k.mesh(k.box(6.6, 0.08, 0.5, 0.02), dark, { comp: 'hull', part: 'hull', parent: hull, pos: V(-0.4, 1.38, s * 1.34) });
    for (let i = 0; i < 3; i++) k.mesh(k.box(0.14, 0.18, 0.12, 0.02), dark, { comp: 'hull', part: 'hull', parent: hull, pos: V(-1.6 + i * 1.3, 1.85, s * 1.36) });
  });
  // roof kit: RCWS, hatches, periscopes, smoke launchers, antennae
  const rw = k.group('rcws', hull); rw.position.set(0.4, 2.06, 0);
  k.mesh(k.cyl(0.42, 0.46, 0.16, 28), dark, { comp: 'hull', part: 'hull', parent: rw });
  k.mesh(k.box(0.8, 0.42, 0.6, 0.06), paint, { comp: 'hull', part: 'hull', parent: rw, pos: V(0, 0.3, 0) });
  k.mesh(k.cyl(0.045, 0.05, 1.7, 14, 'x'), dark, { comp: 'hull', part: 'hull', parent: rw, pos: V(1.2, 0.34, 0.12) });
  k.mesh(k.box(0.3, 0.2, 0.22, 0.03), k.mat('hull', 0x2d3022), { comp: 'hull', part: 'hull', parent: rw, pos: V(0.2, 0.62, -0.2) });
  [[-1.4, 0.55], [-1.4, -0.55], [1.6, 0.55]].forEach(([x, z]) => k.mesh(k.cyl(0.3, 0.3, 0.07, 24), paint, { comp: 'hull', part: 'hull', parent: hull, pos: V(x, 2.08, z) }));
  [-0.3, -0.1, 0.1].forEach(z => k.mesh(k.box(0.16, 0.1, 0.12, 0.02), k.mat('hull', 0x223040, { metal: 0.5, rough: 0.2 }), { comp: 'hull', part: 'hull', parent: hull, pos: V(2.35, 2.07, z + 0.5) }));
  [1, -1].forEach(s => { for (let i = 0; i < 4; i++) k.mesh(k.cyl(0.05, 0.05, 0.24, 10, 'x'), dark, { comp: 'hull', part: 'hull', parent: hull, pos: V(3.0, 1.95 + (i % 2) * 0.1, s * (0.85 + Math.floor(i / 2) * 0.12)), rot: [0, 0, 0.5] }); });
  k.mesh(k.cyl(0.012, 0.012, 2.2, 6), dark, { comp: 'hull', part: 'hull', parent: hull, pos: V(-3.4, 3.1, 0.9), edges: false });
  k.mesh(k.box(0.1, 1.05, 1.5, 0.03), dark, { comp: 'hull', part: 'hull', parent: hull, pos: V(-3.98, 1.3, 0) });
  // headlight guards
  [1, -1].forEach(s => k.mesh(k.box(0.12, 0.14, 0.2, 0.03), k.mat('hull', 0xe8e1c8, { rough: 0.3 }), { comp: 'hull', part: 'hull', parent: hull, pos: V(3.6, 1.42, s * 0.95) }));
  // stencil markings
  [1, -1].forEach(s => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.47), new THREE.MeshBasicMaterial({ map: stencilTexture('ATLAS', M.hullNo), transparent: true, depthWrite: false }));
    p.position.set(-2.4, 1.32, s * 1.215); p.rotation.y = s > 0 ? 0 : Math.PI; hull.add(p); M.decals.push(p);
  });
  // running gear: 8 wheels, struts, strut valve
  const run = M.running;
  const wheels = k.group('wheels', run), susp = k.group('susp', run), ten = k.group('ten', run);
  [2.6, 1.3, -1.1, -2.4].forEach(x => [1, -1].forEach(s => {
    wheel(k, wheels, x, 0.6, s * 1.38, 0.6, 0.44, s);
    k.mesh(k.cyl(0.06, 0.06, 0.75, 12), k.mat('running', 0x8b8e84, { metal: 0.6 }), { comp: 'running', part: 'running.suspension', parent: susp, pos: V(x, 1.0, s * 1.05), rot: [s * 0.5, 0, 0] });
    k.mesh(k.cyl(0.085, 0.085, 0.3, 12), k.mat('running', 0xc9a227), { comp: 'running', part: 'running.suspension', parent: susp, pos: V(x, 1.18, s * 0.96), rot: [s * 0.5, 0, 0] });
  }));
  k.mesh(k.box(0.18, 0.14, 0.12, 0.02), k.mat('running', 0x8b6d2e, { metal: 0.4 }), { comp: 'running', part: 'running.tensioner', parent: ten, pos: V(2.0, 1.12, 0.98) });
  M.pp.position.set(2.15, 1.12, -0.42); M.pp.scale.setScalar(0.82);
  return { length: 8, center: V(0, 1.2, 0) };
}

function buildMBT(k, M) {
  const paint = k.mat('hull', PAINT.MBT, { rough: 0.85 });
  const dark = k.mat('hull', 0x6d5d3a, { rough: 0.85 });
  const hull = M.hull;
  k.mesh(extrudeSide([[-3.62, 0.5], [3.05, 0.5], [3.7, 1.0], [2.0, 1.74], [-3.45, 1.74], [-3.66, 1.45], [-3.66, 0.8]], 2.3), paint, { comp: 'hull', part: 'hull', parent: hull });
  [1, -1].forEach(s => {
    k.mesh(k.box(7.1, 0.12, 0.62, 0.02), paint, { comp: 'hull', part: 'hull', parent: hull, pos: V(-0.1, 1.68, s * 1.5) });
    const skirt = k.mesh(k.box(6.2, 0.62, 0.06, 0.02), dark, { comp: 'hull', part: 'hull', parent: hull, pos: V(0.05, 1.32, s * 1.84) });
    skirt.userData.skirt = true;
    for (let i = 0; i < 6; i++) k.mesh(k.box(0.02, 0.6, 0.065, 0.005), paint, { comp: 'hull', part: 'hull', parent: hull, pos: V(-2.6 + i * 1.03, 1.32, s * 1.845), edges: false });
    k.mesh(k.box(1.0, 0.32, 0.5, 0.04), dark, { comp: 'hull', part: 'hull', parent: hull, pos: V(-2.6, 1.9, s * 1.45) });
  });
  // turret
  const tur = k.group('turret', hull); tur.position.set(0.3, 1.76, 0);
  const tShape = [[1.55, 0.45], [1.3, 1.15], [-0.6, 1.3], [-1.8, 1.0], [-1.95, 0], [-1.8, -1.0], [-0.6, -1.3], [1.3, -1.15], [1.55, -0.45]];
  const sh = new THREE.Shape(tShape.map(([x, z]) => new THREE.Vector2(x, -z)));
  const tg = new THREE.ExtrudeGeometry(sh, { depth: 0.72, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.06, bevelSegments: 1 });
  tg.rotateX(-Math.PI / 2);
  k.mesh(tg, paint, { comp: 'hull', part: 'hull', parent: tur });
  k.mesh(k.cyl(1.05, 1.1, 0.12, 36), dark, { comp: 'hull', part: 'hull', parent: tur, pos: V(0, -0.04, 0) });
  k.mesh(k.box(0.5, 0.5, 0.7, 0.05), dark, { comp: 'hull', part: 'hull', parent: tur, pos: V(1.65, 0.38, 0) });
  const gun = k.group('gun', tur); gun.position.set(1.9, 0.4, 0); gun.rotation.z = 0.03;
  k.mesh(k.cyl(0.1, 0.12, 4.6, 20, 'x'), paint, { comp: 'hull', part: 'hull', parent: gun, pos: V(2.3, 0, 0) });
  k.mesh(k.cyl(0.16, 0.16, 0.7, 20, 'x'), dark, { comp: 'hull', part: 'hull', parent: gun, pos: V(2.1, 0, 0) });
  k.mesh(k.cyl(0.13, 0.13, 0.28, 20, 'x'), dark, { comp: 'hull', part: 'hull', parent: gun, pos: V(4.6, 0, 0) });
  k.mesh(k.cyl(0.3, 0.32, 0.3, 24), dark, { comp: 'hull', part: 'hull', parent: tur, pos: V(-0.4, 0.86, 0.55) });
  k.mesh(k.box(0.4, 0.28, 0.3, 0.04), k.mat('hull', 0x2c2a22), { comp: 'hull', part: 'hull', parent: tur, pos: V(0.4, 0.88, -0.6) });
  k.mesh(k.cyl(0.03, 0.03, 0.9, 8, 'x'), k.mat('hull', 0x2c2a22), { comp: 'hull', part: 'hull', parent: tur, pos: V(-0.1, 1.08, 0.55) });
  k.mesh(k.cyl(0.012, 0.012, 2.4, 6), k.mat('hull', 0x2c2a22), { comp: 'hull', part: 'hull', parent: tur, pos: V(-1.5, 1.9, -0.7), edges: false });
  k.mesh(k.box(0.9, 0.5, 2.2, 0.05), dark, { comp: 'hull', part: 'hull', parent: tur, pos: V(-2.05, 0.35, 0) });
  [1, -1].forEach(s => { for (let i = 0; i < 4; i++) k.mesh(k.cyl(0.05, 0.05, 0.22, 10, 'x'), k.mat('hull', 0x2c2a22), { comp: 'hull', part: 'hull', parent: tur, pos: V(1.0 - i * 0.12, 0.62, s * 1.15), rot: [0, s * 0.5, 0.4] }); });
  M.turret = tur;
  [1, -1].forEach(s => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.5), new THREE.MeshBasicMaterial({ map: stencilTexture('BASTION', M.hullNo), transparent: true, depthWrite: false }));
    p.position.set(-0.6, 1.32, s * 1.875); p.rotation.y = s > 0 ? 0 : Math.PI; hull.add(p); M.decals.push(p);
  });
  // running gear: tracks
  const run = M.running;
  const wheels = k.group('wheels', run), susp = k.group('susp', run), ten = k.group('ten', run);
  const mRub = k.mat('running', 0x2a2b27, { rough: 0.9 }), mRw = k.mat('running', 0x6b5d3c), mSteel = k.mat('running', 0x55574f, { metal: 0.6 });
  const mTrack = k.mat('running', 0x34352f, { metal: 0.5, rough: 0.6 });
  [1, -1].forEach(s => {
    const z = s * 1.5;
    for (let i = 0; i < 7; i++) {
      const x = 2.45 - i * 0.82;
      const rw = k.group('rw', wheels); rw.position.set(x, 0.52, z);
      k.mesh(k.cyl(0.33, 0.33, 0.12, 26, 'z'), mRub, { comp: 'running', part: 'running.wheels', parent: rw, pos: V(0, 0, 0.09), edges: false });
      k.mesh(k.cyl(0.33, 0.33, 0.12, 26, 'z'), mRub, { comp: 'running', part: 'running.wheels', parent: rw, pos: V(0, 0, -0.09), edges: false });
      k.mesh(k.cyl(0.25, 0.25, 0.3, 20, 'z'), mRw, { comp: 'running', part: 'running.wheels', parent: rw });
      k.mesh(k.box(0.55, 0.07, 0.08, 0.02), mSteel, { comp: 'running', part: 'running.suspension', parent: susp, pos: V(x + 0.22, 0.62, s * 1.27), rot: [0, 0, -0.35] });
    }
    for (let i = 0; i < 3; i++) k.mesh(k.cyl(0.11, 0.11, 0.2, 16, 'z'), mRw, { comp: 'running', part: 'running.wheels', parent: wheels, pos: V(1.8 - i * 1.7, 1.12, z) });
    const sp = k.group('sprocket', wheels); sp.position.set(-3.3, 0.92, z);
    k.mesh(k.cyl(0.34, 0.34, 0.24, 13, 'z'), mSteel, { comp: 'running', part: 'running.wheels', parent: sp });
    k.mesh(k.cyl(0.18, 0.2, 0.36, 16, 'z'), mRw, { comp: 'running', part: 'running.wheels', parent: sp });
    const id = k.group('idler', ten); id.position.set(3.25, 0.84, z);
    k.mesh(k.cyl(0.3, 0.3, 0.26, 24, 'z'), mRw, { comp: 'running', part: 'running.tensioner', parent: id });
    k.mesh(k.cyl(0.07, 0.07, 0.55, 12, 'x'), k.mat('running', 0xc9a227), { comp: 'running', part: 'running.tensioner', parent: ten, pos: V(2.85, 0.98, s * 1.25) });
    // track links (instanced)
    const path = new THREE.CurvePath();
    const pts = [[-3.3, 0.58], [2.5, 0.19], [3.55, 0.84], [3.0, 1.27], [-3.3, 1.27], [-3.66, 0.92]];
    const curve = new THREE.CatmullRomCurve3(pts.map(([x, y]) => V(x, y, z)), true, 'catmullrom', 0.08);
    path.add(curve);
    const n = 118, link = new THREE.BoxGeometry(0.13, 0.05, 0.62);
    const inst = new THREE.InstancedMesh(link, mTrack, n);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < n; i++) {
      const t = i / n, p = curve.getPointAt(t), tg = curve.getTangentAt(t);
      dummy.position.copy(p); dummy.rotation.set(0, 0, Math.atan2(tg.y, tg.x)); dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.castShadow = true; inst.userData = { comp: 'running', part: 'running.wheels' };
    wheels.add(inst); M.pickables.push(inst);
  });
  M.pp.position.set(-2.15, 1.05, 0); M.pp.rotation.y = Math.PI; M.pp.scale.setScalar(0.9);
  return { length: 8.2, center: V(0.4, 1.2, 0) };
}

function buildTRK(k, M) {
  const paint = k.mat('hull', PAINT.TRK, { rough: 0.85 });
  const dark = k.mat('hull', 0x353b22, { rough: 0.9 });
  const canvas = k.mat('hull', 0x6b6a45, { rough: 1, side: THREE.DoubleSide });
  const glass = k.mat('hull', 0x24303a, { metal: 0.6, rough: 0.15 });
  const hull = M.hull;
  [0.5, -0.5].forEach(z => k.mesh(k.box(7.4, 0.24, 0.16, 0.02), dark, { comp: 'hull', part: 'hull', parent: hull, pos: V(0.1, 0.98, z) }));
  k.mesh(extrudeSide([[1.35, 1.25], [2.95, 1.25], [3.05, 2.15], [2.72, 2.95], [1.35, 2.95]], 2.3, 0.05), paint, { comp: 'hull', part: 'hull', parent: hull });
  k.mesh(k.box(1.45, 0.8, 2.24, 0.12), paint, { comp: 'hull', part: 'hull', parent: hull, pos: V(3.72, 1.72, 0), cast: true });
  k.mesh(k.box(0.06, 0.5, 1.4, 0.02), dark, { comp: 'hull', part: 'hull', parent: hull, pos: V(4.46, 1.68, 0) });
  for (let i = 0; i < 7; i++) k.mesh(k.box(0.02, 0.46, 0.04, 0.005), k.mat('hull', 0x9a9c8a, { metal: 0.5 }), { comp: 'hull', part: 'hull', parent: hull, pos: V(4.5, 1.68, -0.6 + i * 0.2), edges: false });
  const ws = k.mesh(new THREE.PlaneGeometry(0.85, 2.0), glass, { comp: 'hull', part: 'hull', parent: hull, pos: V(2.91, 2.56, 0), rot: [0, Math.PI / 2, 0], edges: false });
  ws.rotation.set(0, Math.PI / 2, 0); ws.rotateX(-0.36);
  [1, -1].forEach(s => k.mesh(new THREE.PlaneGeometry(1.1, 0.55), glass, { comp: 'hull', part: 'hull', parent: hull, pos: V(2.1, 2.5, s * 1.2), rot: [0, s > 0 ? 0 : Math.PI, 0], edges: false }));
  k.mesh(k.box(4.6, 0.12, 2.4, 0.02), dark, { comp: 'hull', part: 'hull', parent: hull, pos: V(-1.15, 1.2, 0) });
  [1, -1].forEach(s => k.mesh(k.box(4.6, 0.55, 0.06, 0.02), paint, { comp: 'hull', part: 'hull', parent: hull, pos: V(-1.15, 1.52, s * 1.18) }));
  k.mesh(k.box(0.06, 0.55, 2.4, 0.02), paint, { comp: 'hull', part: 'hull', parent: hull, pos: V(-3.43, 1.52, 0) });
  const cg = new THREE.CylinderGeometry(1.2, 1.2, 4.6, 28, 1, true, 0, Math.PI); cg.rotateZ(Math.PI / 2); cg.rotateX(Math.PI / 2); cg.rotateY(Math.PI / 2);
  const cover = k.mesh(cg, canvas, { comp: 'hull', part: 'hull', parent: hull, pos: V(-1.15, 1.78, 0) });
  cover.scale.set(1, 0.85, 1);
  for (let i = 0; i < 5; i++) k.mesh(new THREE.TorusGeometry(1.21, 0.025, 6, 28, Math.PI).rotateY(Math.PI / 2), dark, { comp: 'hull', part: 'hull', parent: hull, pos: V(-3.3 + i * 1.07, 1.78, 0), edges: false }).scale.set(1, 0.85, 1);
  k.mesh(k.cyl(0.07, 0.07, 1.6, 12), k.mat('hull', 0x2c2c28, { metal: 0.5 }), { comp: 'hull', part: 'hull', parent: hull, pos: V(1.25, 2.4, -1.05) });
  k.mesh(k.cyl(0.26, 0.26, 0.9, 20, 'x'), k.mat('hull', 0x3c4227), { comp: 'hull', part: 'hull', parent: hull, pos: V(0.6, 0.85, 1.05) });
  k.mesh(k.box(0.2, 0.22, 2.5, 0.04), dark, { comp: 'hull', part: 'hull', parent: hull, pos: V(4.55, 1.05, 0) });
  [1, -1].forEach(s => k.mesh(k.box(0.12, 0.14, 0.24, 0.03), k.mat('hull', 0xe8e1c8, { rough: 0.3 }), { comp: 'hull', part: 'hull', parent: hull, pos: V(4.45, 1.92, s * 0.85) }));
  [1, -1].forEach(s => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.47), new THREE.MeshBasicMaterial({ map: stencilTexture('MULE', M.hullNo), transparent: true, depthWrite: false }));
    p.position.set(-1.6, 1.52, s * 1.215); p.rotation.y = s > 0 ? 0 : Math.PI; hull.add(p); M.decals.push(p);
  });
  M.cargo = cover;
  const run = M.running;
  const wheels = k.group('wheels', run), susp = k.group('susp', run), ten = k.group('ten', run);
  [3.3, -2.1].forEach(x => [1, -1].forEach(s => {
    wheel(k, wheels, x, 0.62, s * 1.08, 0.62, 0.42, s);
    for (let l = 0; l < 4; l++) k.mesh(k.box(1.2 - l * 0.18, 0.04, 0.12, 0.01), k.mat('running', 0x55574f, { metal: 0.5 }), { comp: 'running', part: 'running.suspension', parent: susp, pos: V(x, 0.84 - l * 0.045, s * 0.5) });
  }));
  wheel(k, wheels, 1.05, 1.55, 0, 0.55, 0.38, 1).rotation.x = Math.PI / 2;
  k.mesh(k.box(0.16, 0.12, 0.1, 0.02), k.mat('running', 0x8b6d2e, { metal: 0.4 }), { comp: 'running', part: 'running.tensioner', parent: ten, pos: V(3.3, 0.98, 0.72) });
  M.pp.position.set(3.55, 1.45, 0); M.pp.scale.setScalar(0.7);
  return { length: 9, center: V(0.5, 1.4, 0) };
}

// ---------- model ----------
export class VehicleModel {
  constructor(type = 'APC', { hullNo = '' } = {}) {
    this.type = type;
    this.hullNo = hullNo;
    this.root = new THREE.Group(); this.root.name = 'vehicle-' + type;
    this.mats = {}; this.pickables = []; this.decals = [];
    this.edgeMat = new THREE.LineBasicMaterial({ color: 0x1e2117, transparent: true, opacity: 0.5 });
    this.hotEdge = new THREE.LineBasicMaterial({ color: 0xe8571b, transparent: true, opacity: 1 });
    const k = new Kit(this);
    this.hull = k.group('hull');
    this.running = k.group('running'); this.running.userData.comp = 'running';
    this.pp = k.group('powerpack');
    this.comps = buildPowerpack(k, this.pp);
    this.fan = this.comps.fan; delete this.comps.fan;
    this.comps.running = this.running;
    const info = (type === 'MBT' ? buildMBT : type === 'TRK' ? buildTRK : buildAPC)(k, this);
    this.info = info;
    // remember rest transforms
    this.rest = new Map();
    this.root.traverse(o => this.rest.set(o, { p: o.position.clone(), r: o.rotation.clone() }));
    this.explodeT = 0; this.explodeTarget = 0;
    this.partAnim = new Map();
    this.highlighted = new Set();
    this.heat = null; this.running_ = false; this.time = 0;
    this.xray = false;
  }

  partObjects(id) {
    const out = [];
    this.root.traverse(o => { if (o.isMesh && (o.userData.part === id || o.userData.comp === id)) out.push(o); });
    return out;
  }
  partCenter(id) {
    const box = new THREE.Box3();
    this.partObjects(id).forEach(o => box.expandByObject(o));
    return box.isEmpty() ? this.root.position.clone() : box.getCenter(new THREE.Vector3());
  }
  partBox(id) { const box = new THREE.Box3(); this.partObjects(id).forEach(o => box.expandByObject(o)); return box; }
  objectFor(id) {
    if (this.comps[id]) return this.comps[id];
    const objs = this.partObjects(id);
    const g = new THREE.Group();
    // a proxy box for framing
    const b = this.partBox(id); const s = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
    const m = new THREE.Mesh(new THREE.BoxGeometry(Math.max(s.x, 0.2), Math.max(s.y, 0.2), Math.max(s.z, 0.2)));
    m.position.copy(c); g.add(m);
    return objs.length ? g : this.root;
  }

  setExplode(on) { this.explodeTarget = on ? 1 : 0; }
  setXray(on) {
    this.xray = on;
    (this.mats.hull || []).forEach(m => { m.transparent = on; m.opacity = on ? 0.1 : 1; m.depthWrite = !on; m.needsUpdate = true; });
    this.hull.traverse(o => { if (o.isMesh) { o.castShadow = !on; o.userData.pick = !on; } });
    this.decals.forEach(d => (d.visible = !on));
  }
  setHullVisible(v) { this.hull.visible = v; this.running.visible = v; }

  /** health: { compId: 0..1 } or null to restore paint */
  setHeat(health) {
    this.heat = health;
    for (const [comp, mats] of Object.entries(this.mats)) {
      if (comp === 'hull') continue;
      const h = health ? health[comp] : null;
      mats.forEach(m => {
        if (h == null) { m.color.copy(m.userData.base); m.emissive.setRGB(0, 0, 0); return; }
        const c = new THREE.Color(h >= 0.75 ? 0x4f8a3c : h >= 0.45 ? 0xd99a1e : 0xc0392b);
        m.color.copy(m.userData.base).lerp(c, 0.82);
        m.emissive.copy(c).multiplyScalar(h < 0.45 ? 0.25 : 0.05);
      });
    }
    if (this.highlighted.size) this.highlight([...this.highlighted]);
  }

  highlight(ids) {
    this.highlighted = new Set((ids || []).filter(Boolean));
    this.root.traverse(o => {
      if (!o.isMesh) return;
      const on = this.highlighted.has(o.userData.part) || this.highlighted.has(o.userData.comp);
      o.children.forEach(e => { if (e.userData.edge) e.material = on ? this.hotEdge : this.edgeMat; });
      // restore any previous private (pulsing) material
      if (o.userData.origMat) { o.material.dispose(); o.material = o.userData.origMat; delete o.userData.origMat; }
      o.userData.hot = false;
      if (on && o.material?.emissive && o.userData.comp !== 'hull') {
        o.userData.origMat = o.material;
        o.material = o.material.clone();   // private copy so siblings sharing the material don't pulse
        o.userData.hot = true;
      }
    });
  }

  /** Animate a part along a direction (vehicle-local). */
  movePart(id, dir, dist, out = true) {
    const objs = this.partObjects(id);
    const top = new Set();
    objs.forEach(o => { let p = o; while (p.parent && p.parent !== this.root && !Object.values(this.comps).includes(p.parent) && p.parent !== this.pp) p = p.parent; top.add(p); });
    top.forEach(o => this.partAnim.set(o, { dir: new THREE.Vector3(...dir).normalize(), dist, target: out ? 1 : 0, k: this.partAnim.get(o)?.k || 0 }));
  }
  resetParts() { this.partAnim.forEach(a => (a.target = 0)); }

  setEngineRunning(on) { this.running_ = on; }
  setTheme(night) {
    this.edgeMat.color.set(night ? 0xd8d0b4 : 0x1e2117);
    this.edgeMat.opacity = night ? 0.35 : 0.5;
  }

  update(dt) {
    this.time += dt;
    // explode easing
    this.explodeT += (this.explodeTarget - this.explodeT) * Math.min(1, dt * 4);
    const e = this.explodeT;
    for (const [id, g] of Object.entries(this.comps)) {
      const r = this.rest.get(g), v = EXPLODE[id] || V(0, 0, 0);
      g.position.copy(r.p).addScaledVector(v, e);
    }
    const rh = this.rest.get(this.hull);
    this.hull.position.copy(rh.p).add(V(0, 2.6 * e, 0));
    this.running.traverse(o => { if (o.name === 'wheel' || o.name === 'rw') { const r = this.rest.get(o); o.position.z = r.p.z * (1 + 0.35 * e); } });
    // part removal animations
    this.partAnim.forEach((a, o) => {
      a.k += (a.target - a.k) * Math.min(1, dt * 5);
      const r = this.rest.get(o);
      if (r) o.position.copy(r.p).addScaledVector(a.dir, a.dist * a.k);
    });
    // highlight pulse
    const pulse = 0.35 + 0.35 * Math.sin(this.time * 5);
    if (this.highlighted.size) this.root.traverse(o => { if (o.userData.hot && o.material?.emissive) o.material.emissive.setRGB(0.91 * pulse, 0.34 * pulse, 0.1 * pulse); });
    this.hotEdge.opacity = 0.6 + 0.4 * Math.sin(this.time * 5);
    if (this.fan) this.fan.rotation.x += dt * (this.running_ ? 28 : 0);
    if (this.running_) this.comps.engine.position.y = this.rest.get(this.comps.engine).p.y + Math.sin(this.time * 90) * 0.0025;
  }
}

/** Build model + numbered component callouts (CSS2D). */
export function calloutAnchors(model) {
  return COMPONENTS.map(c => ({ id: c.id, num: COMP_NUM[c.id], name: c.name, obj: model.comps[c.id] }));
}
