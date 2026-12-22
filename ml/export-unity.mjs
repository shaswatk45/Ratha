// Exports the three procedural vehicles (src/three/vehicle.js) and the knowledge base for the
// Unity client, so both clients share one 3D model and one set of data. Run `npm run export-unity`.
//
// .bytes layout (little endian), Unity axes (z negated, triangles rewound):
//   f32 x9  power-pack matrix (rows), to turn power-pack directions into vehicle directions
//   u8 n, then n x { str comp, f32 x3 explode offset }
//   u16 n, then n x { str comp, str part, u8 x3 rgb, u8 roughness, u8 metalness, u8 twoSided,
//                     u32 nv, nv x (i16 x3 position in mm, i8 x3 normal), u32 ni, ni x u32, u32 nl, nl x i16 x3 line points }
//   str = u8 length + ASCII
import fs from 'node:fs';
import * as THREE from 'three';

// the model builder draws a few textures; Unity uses plain colours, so an inert canvas is enough
const ctx = new Proxy({}, { get: (t, k) => t[k] ?? (() => ({ width: 0 })), set: (t, k, v) => { t[k] = v; return true; } });
globalThis.document = { createElement: () => ({ getContext: () => ctx, style: {} }) };
const { VehicleModel, PART_LABELS } = await import('../src/three/vehicle.js');

class Writer {
  parts = [];
  put(size, fn) { const b = Buffer.alloc(size); fn(b); this.parts.push(b); }
  u8(v) { this.put(1, b => b.writeUInt8(v)); }
  u16(v) { this.put(2, b => b.writeUInt16LE(v)); }
  u32(v) { this.put(4, b => b.writeUInt32LE(v)); }
  f32(...vs) { for (const v of vs) this.put(4, b => b.writeFloatLE(v)); }
  str(s) { this.u8(s.length); this.parts.push(Buffer.from(s, 'ascii')); }
}
const mm = v => Math.max(-32768, Math.min(32767, Math.round(v * 1000)));

/** Every mesh of the model, instanced meshes expanded, as { mesh, matrix }. */
function* meshes(root) {
  const list = [];
  root.traverse(o => { if (o.isMesh && o.userData.comp) list.push(o); });   // no comp = stencil decal
  for (const o of list) {
    if (!o.isInstancedMesh) { yield { o, matrix: o.matrixWorld }; continue; }
    for (let i = 0; i < o.count; i++) {
      const m = new THREE.Matrix4(); o.getMatrixAt(i, m);
      yield { o, matrix: m.premultiply(o.matrixWorld) };
    }
  }
}

function exportVehicle(type) {
  const model = new VehicleModel(type);
  model.root.updateMatrixWorld(true);
  const w = new Writer();
  const p = model.pp.matrixWorld.elements;   // column-major; z is negated on both sides for Unity
  w.f32(p[0], p[4], -p[8], p[1], p[5], -p[9], -p[2], -p[6], p[10]);

  // merge by part and paint
  const groups = new Map();
  const pos = new THREE.Vector3(), nor = new THREE.Vector3(), normalMatrix = new THREE.Matrix3();
  for (const { o, matrix } of meshes(model.root)) {
    const { comp, part } = o.userData, mat = o.material;
    const color = mat.color.clone().getHex(THREE.SRGBColorSpace);
    const key = [part, color, mat.roughness, mat.metalness, mat.side].join('|');
    let g = groups.get(key);
    if (!g) groups.set(key, g = { comp, part, color, mat, verts: [], index: [], seen: new Map(), lines: [] });
    normalMatrix.getNormalMatrix(matrix);
    const P = o.geometry.attributes.position, N = o.geometry.attributes.normal, I = o.geometry.index;
    const flip = matrix.determinant() < 0;
    const id = i => {
      pos.fromBufferAttribute(P, i).applyMatrix4(matrix);
      nor.fromBufferAttribute(N, i).applyMatrix3(normalMatrix).normalize();
      const v = [mm(pos.x), mm(pos.y), mm(-pos.z), Math.round(nor.x * 127), Math.round(nor.y * 127), Math.round(-nor.z * 127)];
      const k = v.join();
      if (!g.seen.has(k)) { g.seen.set(k, g.verts.length); g.verts.push(v); }
      return g.seen.get(k);
    };
    const n = I ? I.count : P.count;
    for (let i = 0; i < n; i += 3) {
      const t = [0, 1, 2].map(j => id(I ? I.getX(i + j) : i + j));
      if (t[0] === t[1] || t[1] === t[2] || t[0] === t[2]) continue;
      g.index.push(...(flip ? t : [t[0], t[2], t[1]]));
    }
    for (const e of o.children) if (e.userData.edge) {
      const E = e.geometry.attributes.position;
      for (let i = 0; i < E.count; i++) { pos.fromBufferAttribute(E, i).applyMatrix4(matrix); g.lines.push([mm(pos.x), mm(pos.y), mm(-pos.z)]); }
    }
  }

  // exploded-view offsets, measured by running the web animation to its end
  const at = o => o.getWorldPosition(new THREE.Vector3());
  const moving = { ...model.comps, hull: model.hull };
  const before = Object.entries(moving).map(([id, o]) => [id, o, at(o)]);
  model.setExplode(true);
  for (let i = 0; i < 200; i++) model.update(0.1);
  model.root.updateMatrixWorld(true);
  w.u8(before.length);
  for (const [id, o, b] of before) { const d = at(o).sub(b); w.str(id); w.f32(d.x, d.y, -d.z); }

  w.u16(groups.size);
  let nv = 0;
  for (const g of groups.values()) {
    w.str(g.comp); w.str(g.part);
    w.u8(g.color >> 16); w.u8((g.color >> 8) & 255); w.u8(g.color & 255);
    w.u8(Math.round((g.mat.roughness ?? 1) * 255)); w.u8(Math.round((g.mat.metalness ?? 0) * 255)); w.u8(g.mat.side === THREE.DoubleSide ? 1 : 0);
    nv += g.verts.length;
    w.u32(g.verts.length);
    w.put(g.verts.length * 9, b => g.verts.forEach((v, i) => {
      for (let k = 0; k < 3; k++) { b.writeInt16LE(v[k], i * 9 + k * 2); b.writeInt8(v[3 + k], i * 9 + 6 + k); }
    }));
    w.u32(g.index.length); w.put(g.index.length * 4, b => g.index.forEach((v, i) => b.writeUInt32LE(v, i * 4)));
    w.u32(g.lines.length); w.put(g.lines.length * 6, b => g.lines.forEach((v, i) => v.forEach((c, k) => b.writeInt16LE(c, i * 6 + k * 2))));
  }
  const data = Buffer.concat(w.parts);
  fs.writeFileSync(new URL(`${type}.bytes`, dir), data);
  console.log(type, groups.size, 'meshes', nv, 'vertices', (data.length / 1024).toFixed(0), 'KB');
}

const dir = new URL('../unity/Assets/Resources/Models/', import.meta.url);
fs.mkdirSync(dir, { recursive: true });
['APC', 'MBT', 'TRK'].forEach(exportVehicle);
const kb = JSON.parse(fs.readFileSync(new URL('../public/models/kb.json', import.meta.url), 'utf8'));
fs.writeFileSync(new URL('../kb.json', dir), JSON.stringify({ ...kb, partLabels: PART_LABELS }));
console.log('wrote kb.json');
