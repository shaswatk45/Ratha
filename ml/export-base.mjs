// Exports the VR base (src/three/base.js, life.js, realvehicle.js) for the Unity client, so both clients show the
// same hall, vehicles, helicopter and range from one description. Run `npm run export-unity`.
//
// Resources/Base/world.bytes and vehicles.bytes (gzip, little endian), Unity axes (z negated, triangles rewound):
//   u16 n, then n x { str name, f32 x3 pivot, u32 nv, nv x vertex, u32 ni, ni x u32 }
//   vertex = f32 x3 position, i8 x3 normal, i8 unused, u8 x3 colour (sRGB), u8 limb + 2 (crew), u8 roughness, u8 metalness, u8 kind x 32, u8 occlusion
// Resources/Base/noise.bytes (gzip): two 256 x 256 RGBA textures, "grunge" then "normal"
// Resources/Base/plan.json: solid blocks, plants, lamps of the vehicles. Its x and z are the web version's.
import fs from 'node:fs';
import zlib from 'node:zlib';
import * as THREE from 'three';

// no graphics here: whatever the scene code asks of the browser or the renderer is answered with a stand-in
const inert = () => { const f = () => {}; return new Proxy(f, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k in t && k !== 'name' && k !== 'length' ? t[k] : (t[k] = inert())), set: (t, k, v) => { t[k] = v; return true; }, apply: () => inert() }); };
globalThis.document = { createElement: () => ({ getContext: () => inert(), style: {} }) };
THREE.PMREMGenerator.prototype.fromScene = () => ({ texture: null });
const { createBase, groundY } = await import('../src/three/base.js');
const { createLife } = await import('../src/three/life.js');
const { shapeOf, CAMOUFLAGE } = await import('../src/three/realvehicle.js');

const scene = new THREE.Scene(), sun = new THREE.DirectionalLight(), camera = new THREE.PerspectiveCamera(); scene.add(sun);
const stage = { scene, sun, camera, renderer: inert() };
const base = createBase(stage, { stands: [] });
const life = createLife({ stage, base, fx: inert(), sound: inert(), tell() {}, duty() {}, onScanned() {}, addYaw() {} });
scene.updateMatrixWorld(true);

const dir = new URL('../unity/Assets/Resources/Base/', import.meta.url); fs.mkdirSync(dir, { recursive: true });
const v = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3(), c = new THREE.Color();
const byte = x => Math.max(0, Math.min(255, Math.round(x * 255)));

class Pack {
  chunks = []; count = 0; report = [];
  add(name, geo, { matrix = null, pivot = null } = {}) {
    const { position: P, normal: N, color: C, aSurf: S, limb: L } = geo.attributes, I = geo.index, ni = I ? I.count : P.count, flip = matrix ? matrix.determinant() < 0 : false;
    const at = new Map(), rows = [], index = new Uint32Array(ni); if (matrix) nm.getNormalMatrix(matrix);
    for (let k = 0; k < ni; k++) {
      const i = I ? I.getX(k) : k; v.fromBufferAttribute(P, i); n.fromBufferAttribute(N, i); if (matrix) { v.applyMatrix4(matrix); n.applyMatrix3(nm).normalize(); }
      c.setRGB(...(C ? [C.getX(i), C.getY(i), C.getZ(i)] : [1, 1, 1])).convertLinearToSRGB();
      const b = Buffer.alloc(24); b.writeFloatLE(v.x, 0); b.writeFloatLE(v.y, 4); b.writeFloatLE(-v.z, 8); [n.x, n.y, -n.z].forEach((x, j) => b.writeInt8(Math.max(-127, Math.min(127, Math.round(x * 127))), 12 + j)); 
      [c.r, c.g, c.b].forEach((x, j) => (b[16 + j] = byte(x))); b[19] = 2 + (L ? L.getX(i) : 0); (S ? [S.getX(i), S.getY(i), (S.getZ(i) * 32) / 255, S.getW(i)] : [1, 0, 0, 1]).forEach((x, j) => (b[20 + j] = byte(x)));
      const key = b.toString('latin1'); if (!at.has(key)) { at.set(key, rows.length); rows.push(b); } index[k] = at.get(key);
    }
    if (!flip) for (let k = 0; k < ni; k += 3) [index[k + 1], index[k + 2]] = [index[k + 2], index[k + 1]];   // z is negated, which turns every triangle over
    const head = Buffer.alloc(1 + name.length + 16); head[0] = name.length; head.write(name, 1, 'ascii'); (pivot || [0, 0, 0]).forEach((x, j) => head.writeFloatLE(j === 2 ? -x : x, 1 + name.length + j * 4)); head.writeUInt32LE(rows.length, 1 + name.length + 12);
    const mid = Buffer.alloc(4); mid.writeUInt32LE(ni); this.chunks.push(head, ...rows, mid, Buffer.from(index.buffer)); this.count++; this.report.push(`${name} ${rows.length}`);
  }
  save(file) { const h = Buffer.alloc(2); h.writeUInt16LE(this.count); const z = zlib.gzipSync(Buffer.concat([h, ...this.chunks]), { level: 9 }); fs.writeFileSync(new URL(file, dir), z); console.log(file, (z.length / 1024).toFixed(0), 'KB |', this.report.join(', ')); }
}
const find = name => { let r = null; scene.traverse(o => { if (!r && o.name === name) r = o; }); if (!r) throw new Error('not in the scene: ' + name); return r; };

const world = new Pack();
for (const name of ['building', 'outside', 'props', 'posts', 'slots', 'lamps', 'flood', 'beacons', 'tips']) { const m = find(name); world.add(name, m.geometry, { matrix: m.matrixWorld }); }
for (const name of ['crane', 'trolley', 'ropes', 'hook', 'radar']) world.add(name, base[name].geometry);
for (const name of ['heli', 'rotor', 'tail', 'crew', 'drone', 'extinguisher', 'target', 'bush', 'rock']) world.add(name, find(name).geometry);
world.add('jet', find('jets').children[0].geometry);
world.save('world.bytes');

const cars = new Pack(), plan = { blocks: base.blocks.map(b => b.map(x => Math.round(x * 100) / 100)), lamps: {}, camo: {}, plants: {}, ground: [] };
for (const type of ['MBT', 'APC', 'TRK']) {
  const S = shapeOf(type), at = k => S.place[k].toArray();
  for (const k of Object.keys(S.geos)) cars.add(`${type}.${k}`, S.geos[k], { pivot: at(k) });
  S.cloth.forEach((x, i) => cars.add(`${type}.cloth${i}`, x.geo, { matrix: x.m }));
  cars.add(`${type}.farBody`, S.far.body); if (S.far.turret) cars.add(`${type}.farTurret`, S.far.turret, { pivot: at('turret') }); cars.add(`${type}.distant`, S.distant);
  plan.lamps[type] = S.lamps; plan.camo[type] = CAMOUFLAGE[type].map(x => '#' + x.toString(16).padStart(6, '0'));
}
cars.save('vehicles.bytes');

const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), e = new THREE.Euler();
for (const name of ['bush', 'rock']) { const o = find(name); plan.plants[name] = Array.from({ length: o.count }, (_, i) => { o.getMatrixAt(i, m); m.decompose(v, q, s); e.setFromQuaternion(q, 'YXZ'); return [v.x, v.y, v.z, e.y, s.x].map(x => Math.round(x * 100) / 100); }); }
for (let i = 0; i < 12; i++) { const x = -210 + i * 38, z = -140 + i * 47; plan.ground.push([x, z, groundY(x, z)]); }   // the self-test compares Unity's ground with these
fs.writeFileSync(new URL('plan.json', dir), JSON.stringify(plan));
const U = base.U; fs.writeFileSync(new URL('noise.bytes', dir), zlib.gzipSync(Buffer.concat([U.uGrunge, U.uNrm].map(t => Buffer.from(t.value.image.data))), { level: 9 }));
console.log('plan.json', plan.blocks.length, 'blocks', plan.plants.bush.length + plan.plants.rock.length, 'plants');
process.exit(0);
