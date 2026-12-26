// RATHA: realistic surfaces for the VR hangar, made to run twice per frame on a phone.
//   1 procedural noise   tileable noise textures computed at start-up, no image files
//   2 normal mapping     cast-steel grain and ribs from a noise height field
//   3 roughness map      paint, bare steel, rubber, canvas and dust each shine differently
//   4 ambient occlusion  baked per vertex (realvehicle.js), applied here
//   6 subsurface         thinMaterial(): cloth lit from behind
//   8 water caustics     light from the wash pit rippling over what stands beside it
//   9 fresnel rim light  a bright edge where a surface turns away from the eye
import * as THREE from 'three';

export const KIND = { METAL: 0, PAINT: 1, RUBBER: 2, GLASS: 3, CANVAS: 4, FINS: 5, WALL: 6 };

// ---------- 1: tileable noise ----------
function lattice(seed) {
  const t = new Float32Array(4096); let s = seed >>> 0 || 1;
  for (let i = 0; i < t.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; t[i] = s / 4294967296; }
  return (x, y, p) => t[((((y % p) + p) % p) * 64 + (((x % p) + p) % p) * 7 + p * 131) & 4095];
}
function valueNoise(L, x, y, p) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = L(x0, y0, p), b = L(x0 + 1, y0, p), c = L(x0, y0 + 1, p), d = L(x0 + 1, y0 + 1, p);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function field(size, fn) {   // evaluated on a tile, then stretched to 0..1
  const f = new Float32Array(size * size); let lo = Infinity, hi = -Infinity;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const v = fn(x / size, y / size); f[y * size + x] = v; if (v < lo) lo = v; if (v > hi) hi = v; }
  for (let i = 0; i < f.length; i++) f[i] = (f[i] - lo) / (hi - lo);
  return f;
}
const fbm = (L, base, oct) => (x, y) => { let s = 0, a = 0.5, p = base; for (let o = 0; o < oct; o++, a *= 0.5, p *= 2) s += a * valueNoise(L, x * p, y * p, p); return s; };
function cells(L, n) {   // distance to the border between random cells: cracks, and the bright lines of caustics
  return (x, y) => {
    let f1 = 9, f2 = 9; const X = x * n, Y = y * n, cx = Math.floor(X), cy = Math.floor(Y);
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const gx = cx + i, gy = cy + j, dx = gx + L(gx, gy, n) - X, dy = gy + L(gx + 17, gy + 5, n) - Y, d = Math.hypot(dx, dy);
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
    }
    return f2 - f1;
  };
}
function texture(size, channels) {
  const px = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) for (let c = 0; c < 4; c++) px[i * 4 + c] = Math.round(255 * (channels[c] ? channels[c][i] : 1));
  const t = new THREE.DataTexture(px, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

let shared = null;
/** Textures and uniforms shared by every surface; one set per page. */
export function surfaceUniforms() {
  if (shared) return shared;
  const n = 256, A = lattice(11), B = lattice(29), C = lattice(53);
  const large = field(n, fbm(A, 4, 5)), fine = field(n, fbm(B, 16, 4)), chips = field(n, (x, y) => 1 - Math.abs(2 * fbm(C, 6, 4)(x, y) - 1) + 0.35 * valueNoise(B, x * 64, y * 64, 64));
  const crack = field(n, cells(A, 5)), grain = field(n, (x, y) => fbm(C, 24, 3)(x, y) + 0.35 * fbm(A, 6, 3)(x, y));
  const nx = new Float32Array(n * n), ny = new Float32Array(n * n), at = (x, y) => grain[((y + n) % n) * n + ((x + n) % n)];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {   // 2: slopes of the height field
    nx[y * n + x] = Math.min(1, Math.max(0, 0.5 + (at(x - 1, y) - at(x + 1, y)) * 2.2));
    ny[y * n + x] = Math.min(1, Math.max(0, 0.5 + (at(x, y - 1) - at(x, y + 1)) * 2.2));
  }
  const web = field(n, (x, y) => { const wx = x + 0.03 * Math.sin(y * Math.PI * 4), wy = y + 0.03 * Math.sin(x * Math.PI * 4); return Math.exp(-9 * cells(C, 6)(((wx % 1) + 1) % 1, ((wy % 1) + 1) % 1)); });
  shared = {
    uGrunge: { value: texture(n, [large, fine, chips, crack]) },
    uNrm: { value: texture(n, [nx, ny, grain]) },
    uCaus: { value: texture(n, [web, web, web]) },
    uTime: { value: 0 },
    uPool: { value: new THREE.Vector4(0, 0, 0, 0) },              // wash pit: x0, z0, x1, z1
    uToSun: { value: SUN.clone().negate().normalize() },          // world direction towards the sun
    uNight: { value: 0 },
    uRim: { value: new THREE.Color(1.0, 0.82, 0.58).multiplyScalar(0.55) },
  };
  return shared;
}

// ---------- the big hall and the sun ----------
export const HALL = { x: 48, z: 30, h: 18, door: 20, doorH: 12.5 };   // half width, half depth, roof, half door width and its height
export const SUN = new THREE.Vector3(-0.38, -1, 0.3);                    // the way the light travels, per metre down
/** Sunlight reaching a point: through the long roof lights inside, past the building outside. Exact, soft-edged and free of shadow-map limits. */
export const SUN_GLSL = `
  uniform float uNight;
  float indoors(vec3 w) { return step(abs(w.x), 48.08) * step(abs(w.z), 30.08) * step(w.y, 18.02); }
  float sunAt(vec3 w) {
    if (indoors(w) > 0.5) {
      float k = 18.0 - w.y, s = 0.04 + 0.016 * k; vec2 q = w.xz - vec2(-0.38, 0.30) * k; float x = abs(mod(q.x + 8.0, 16.0) - 8.0);
      return (1.0 - smoothstep(2.5 - s, 2.5 + s, x)) * step(abs(q.x), 40.0) * smoothstep(-27.0 - s, -27.0 + s, q.y) * (1.0 - smoothstep(14.0 - s, 14.0 + s, q.y)) * mix(0.35, 1.0, smoothstep(0.0, 0.10 + s, abs(fract(q.y / 2.6) - 0.5) * 2.6));
    }
    vec3 i = 1.0 / vec3(0.38, 1.0, -0.30), a = (vec3(-48.0, 0.0, -30.0) - w) * i, b = (vec3(48.0, 18.0, 30.0) - w) * i, n = min(a, b), f = max(a, b); float e = min(min(f.x, f.y), f.z);
    return max(max(n.x, n.y), n.z) < e && e > 0.0 ? 0.0 : 1.0;
  }
  float skyAt(vec3 w) { float day = 1.0 - uNight, near = smoothstep(-2.0, 30.0, w.z) * (1.0 - smoothstep(18.0, 40.0, abs(w.x))); return mix(mix(0.10, 1.9, day), 1.0 + 0.7 * near * day, indoors(w)); }
  // pools of light under the lamp posts of the yard, one every 40 m, at night
  vec3 floodAt(vec3 w, float up) { if (uNight < 0.01) return vec3(0.0); vec2 q = mod(w.xz + vec2(20.0, 30.0), 40.0) - 20.0; float on = (1.0 - indoors(w)) * step(abs(w.x), 121.0) * step(31.0, w.z) * step(w.z, 189.0); return vec3(1.0, 0.76, 0.42) * uNight * on * (0.35 + 0.65 * up) * 2.4 * exp(-dot(q, q) / 90.0); }`;

export const CAUSTIC_GLSL = `
  float caustic(vec2 p) {
    float a = texture2D(uCaus, p * 0.21 + uTime * vec2(0.021, 0.013)).r, b = texture2D(uCaus, p * 0.27 - uTime * vec2(0.015, 0.022) + 0.37).r;
    return 3.2 * min(a, b) * (0.35 + a + b);
  }
  float poolDistance(vec2 p) { vec2 c = 0.5 * (uPool.xy + uPool.zw), h = 0.5 * (uPool.zw - uPool.xy); return length(max(abs(p - c) - h, 0.0)); }`;

const VERT_HEAD = `
  attribute vec4 aSurf;   // roughness, metalness, kind, ambient occlusion
  varying vec4 vSurf; varying vec3 vP, vN0, vW;`;
const VERT = `vSurf = aSurf; vP = position; vN0 = normal; 
#ifdef USE_INSTANCING
  vW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
#else
  vW = (modelMatrix * vec4(transformed, 1.0)).xyz;
#endif`;
const FRAG_HEAD = `
  varying vec4 vSurf; varying vec3 vP, vN0, vW;
  uniform sampler2D uGrunge, uNrm, uCaus; uniform float uTime, uCamo, uDust; uniform vec3 uCamoB, uCamoC, uRim; uniform vec4 uTint, uPool; uniform float uScan; uniform vec3 uToSun; uniform mat3 normalMatrix;
  vec2 sUV; vec3 sT, sB, sTex; vec4 sG, sF; float sChip, sDust, sAO;
  float isKind(float k) { return 1.0 - step(0.5, abs(vSurf.z - k)); }
  ${CAUSTIC_GLSL}
  ${SUN_GLSL}`;
const FRAG_COLOR = `{
    // the box side a pixel faces decides its texture axes: one lookup instead of three
    vec3 a = abs(vN0);
    if (a.y >= a.x && a.y >= a.z) { sUV = vP.xz; sT = vec3(1,0,0); sB = vec3(0,0,1); }
    else if (a.x >= a.z) { sUV = vP.zy; sT = vec3(0,0,1); sB = vec3(0,1,0); }
    else { sUV = vP.xy; sT = vec3(1,0,0); sB = vec3(0,1,0); }
    sG = texture2D(uGrunge, sUV * 0.23); sF = texture2D(uGrunge, sUV * 1.6 + 0.31); sTex = texture2D(uNrm, sUV * 1.5).rgb;
    float paint = isKind(1.0), wall = isKind(6.0);
    vec3 c = diffuseColor.rgb;
    float m = 0.5 * (texture2D(uGrunge, vP.xz * 0.11 + 0.13).r + texture2D(uGrunge, vP.xy * vec2(0.11, 0.16) + 0.57).r);
    c = mix(c, uCamoB, uCamo * paint * smoothstep(0.545, 0.565, m));
    c = mix(c, uCamoC, uCamo * paint * smoothstep(0.445, 0.425, m));
    c *= (0.74 + 0.5 * sG.r) * (0.86 + 0.28 * sF.g);
    // paint chipped to the primer and steel, mostly along edges (rounded edges have slanted normals)
    vec3 n = normalize(vN0); float edge = smoothstep(0.12, 0.3, 1.0 - max(abs(n.x), max(abs(n.y), abs(n.z))));
    sChip = (paint + wall * 0.6) * smoothstep(0.80, 0.90, sF.b * 0.72 + sG.b * 0.2 + edge * 0.26);
    c = mix(c, mix(vec3(0.10, 0.085, 0.075), vec3(0.24, 0.10, 0.04), sF.r), sChip);
    // rust and rain running down upright faces
    float streak = texture2D(uGrunge, vec2(sUV.x * 0.9, sUV.y * 0.07)).g * (1.0 - a.y);
    c = mix(c, vec3(0.19, 0.095, 0.045), (paint + wall) * 0.55 * smoothstep(0.66, 0.92, streak));
    // dust settles on top and is thrown up from the ground
    sDust = uDust * clamp(max(vN0.y, 0.0) * smoothstep(0.3, 0.75, sG.g) * 0.5 + smoothstep(1.25, 0.1, vW.y) * (0.2 + 0.75 * sG.r), 0.0, 0.85) * (1.0 - isKind(3.0));
    c = mix(c, vec3(0.30, 0.235, 0.155) * (0.75 + 0.5 * sF.g), sDust);
    c *= 1.0 - isKind(5.0) * 0.6 * step(0.5, fract(vP.y * 58.0));
    diffuseColor.rgb = mix(c, uTint.rgb, uTint.a);
    sAO = vSurf.w * (0.82 + 0.18 * sTex.b) * mix(1.0, 0.55 + 0.45 * smoothstep(0.0, 1.4, vW.y), wall);
  }`;

function hook(mat, uniforms, { vert = '', frag = {} } = {}) {
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_HEAD).replace('#include <project_vertex>', vert + '\n#include <project_vertex>\n' + VERT);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_HEAD)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG_COLOR)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = clamp(mix(mix(vSurf.x * (0.78 + 0.44 * sF.r), 0.42, sChip), 0.96, sDust), 0.04, 1.0);`)
      .replace('#include <metalnessmap_fragment>', `float metalnessFactor = mix(vSurf.y, 0.85, sChip) * (1.0 - sDust);`)
      .replace('#include <normal_fragment_maps>', `{
          vec2 t = sTex.rg * 2.0 - 1.0; float k = 0.22 - 0.11 * isKind(0.0) + 0.4 * isKind(2.0) + 0.25 * isKind(4.0) - 0.2 * isKind(3.0) + 0.35 * sChip;
          t = t * k; float w = fwidth(sUV.x) * 3.333; t.x += isKind(6.0) * 0.6 * cos(sUV.x * 20.944) * (1.0 - smoothstep(0.12, 0.42, w));   // ribbed sheet every 30 cm, fading before it would shimmer
          normal = normalize(normal + (normalMatrix * (sT * t.x + sB * t.y)) * faceDirection);
        }`)
      .replace('#include <aomap_fragment>', `float sSun = sunAt(vW), sSky = skyAt(vW); reflectedLight.indirectDiffuse *= sAO * sSky; reflectedLight.indirectSpecular *= sAO * sAO * mix(1.0, sSky, 0.6); reflectedLight.directDiffuse *= mix(0.6, 1.0, sAO) * sSun; reflectedLight.directSpecular *= sAO * sSun; reflectedLight.indirectDiffuse += diffuseColor.rgb * floodAt(vW, 0.6) * sAO;`)
      .replace('#include <opaque_fragment>', `{
          float rim = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 4.0);
          outgoingLight += uRim * (1.0 - 0.8 * uNight * (1.0 - indoors(vW))) * rim * sAO * (0.25 + 0.75 * max(vN0.y, 0.0)) * (1.0 - isKind(6.0));
          float near = (1.0 - smoothstep(0.0, 3.4, poolDistance(vW.xz))) * smoothstep(2.6, 0.3, vW.y) * (1.0 - max(vN0.y, 0.0));
          if (near > 0.01) outgoingLight += vec3(0.45, 0.78, 0.72) * caustic(vec2(vW.x + vW.z, vW.y * 1.3) * 1.4) * near * (0.04 + diffuseColor.rgb);
          if (uScan > -9.0) { float q = vW.y - uScan; vec2 g = abs(fract(vP.xz * 4.0) - 0.5); outgoingLight += vec3(1.0, 0.36, 0.10) * (2.6 * exp(-abs(q) * 26.0) + 0.5 * exp(-max(q, 0.0) * 2.2) * step(0.0, q) * step(0.46, max(g.x, g.y))); }   // inspection drone
          ${frag.end || ''}
        }\n#include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'ratha-surface' + (frag.end ? '-thin' : '');
  return mat;
}

/** The one material for vehicles, parts and the building; per-vertex data says what each piece is made of. */
export function surfaceMaterial({ camo = null, dust = 1 } = {}) {
  const own = {
    uCamo: { value: camo ? 1 : 0 }, uCamoB: { value: new THREE.Color(camo?.[0] ?? 0) }, uCamoC: { value: new THREE.Color(camo?.[1] ?? 0) },
    uTint: { value: new THREE.Vector4(0, 0, 0, 0) }, uDust: { value: dust }, uScan: { value: -99 },
  };
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
  m.userData.own = own;
  return hook(m, { ...surfaceUniforms(), ...own });
}

/** 6: thin cloth. Sun on the far side shines through, strongest when looking towards the sun. */
export function thinMaterial({ map = null, wave = 0 } = {}) {
  const own = { uCamo: { value: 0 }, uCamoB: { value: new THREE.Color() }, uCamoC: { value: new THREE.Color() }, uTint: { value: new THREE.Vector4(0, 0, 0, 0) }, uDust: { value: 0 }, uScan: { value: -99 }, uWave: { value: wave } };
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, side: THREE.DoubleSide, map });
  m.userData.own = own;
  hook(m, { ...surfaceUniforms(), ...own }, {
    vert: '', frag: { end: `
      vec3 toSun = normalize((viewMatrix * vec4(uToSun, 0.0)).xyz), eye = normalize(vViewPosition);
      float through = max(dot(-normal, toSun), 0.0) * 0.9 + 1.6 * pow(max(dot(-eye, toSun), 0.0), 5.0);
      outgoingLight += diffuseColor.rgb * vec3(1.35, 1.0, 0.72) * through * sunAt(vW) * (1.0 - uNight) * (0.75 + 0.5 * sF.g);` },
  });
  const base = m.onBeforeCompile;
  m.onBeforeCompile = s => {
    base(s);
    s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', '#ifdef USE_MAP\n diffuseColor *= texture2D(map, gl_FrontFacing ? vMapUv : vec2(1.0 - vMapUv.x, vMapUv.y));\n#endif');   // lettering reads the right way on both sides
    s.vertexShader = 'uniform float uWave; uniform float uTime;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      if (uWave > 0.0) { float h = uWave * smoothstep(0.0, 1.0, uv.x); transformed.z += h * (sin(uv.x * 7.0 - uTime * 4.2 + uv.y * 1.3) * 0.7 + sin(uv.x * 13.0 - uTime * 6.1) * 0.3); }`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
      if (uWave > 0.0) { objectNormal = normalize(vec3(-uWave * 5.0 * cos(uv.x * 7.0 - uTime * 4.2 + uv.y * 1.3) * smoothstep(0.0, 1.0, uv.x), 0.0, 1.0)); }`);
  };
  m.customProgramCacheKey = () => 'ratha-thin' + (map ? '-map' : '');
  return m;
}

// ---------- merging many small shapes into one draw call ----------
const _c = new THREE.Color(), _n = new THREE.Matrix3(), _v = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _one = new THREE.Vector3(1, 1, 1);
export class Batch {
  constructor() { this.items = []; }
  /** Adds a geometry with its placement and what it is made of. `at` = [x, y, z], `rot` = Euler angles. */
  add(geo, look, at = [0, 0, 0], rot = null) {
    _m.compose(_v.set(...at), rot ? _q.setFromEuler(_e.set(...rot)) : _q.identity(), _one);
    return this.addMatrix(geo, look, _m);
  }
  addMatrix(geo, look, matrix) { this.items.push({ geo, look, m: matrix.clone() }); return this; }
  get empty() { return !this.items.length; }
  build() {
    let nv = 0, ni = 0;
    for (const { geo } of this.items) { const p = geo.attributes.position; nv += p.count; ni += geo.index ? geo.index.count : p.count; }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), surf = new Float32Array(nv * 4), idx = new Uint32Array(ni);
    let v = 0, i = 0;
    for (const { geo, look, m } of this.items) {
      const p = geo.attributes.position, n = geo.attributes.normal; _n.getNormalMatrix(m); _c.set(look.color);
      const flip = m.determinant() < 0;
      for (let k = 0; k < p.count; k++) {
        _v.fromBufferAttribute(p, k).applyMatrix4(m).toArray(pos, (v + k) * 3);
        _v.fromBufferAttribute(n, k).applyMatrix3(_n).normalize().toArray(nor, (v + k) * 3);
        col[(v + k) * 3] = _c.r; col[(v + k) * 3 + 1] = _c.g; col[(v + k) * 3 + 2] = _c.b;
        surf.set([look.rough ?? 0.8, look.metal ?? 0, look.kind ?? 1, 1], (v + k) * 4);
      }
      const c = geo.index ? geo.index.count : p.count;
      for (let k = 0; k < c; k++) { const kk = flip ? k - (k % 3) + (2 - (k % 3)) : k; idx[i + k] = v + (geo.index ? geo.index.getX(kk) : kk); }
      v += p.count; i += c;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aSurf', new THREE.BufferAttribute(surf, 4));
    g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

/** Gives an ordinary geometry the per-vertex data the surface shader reads. */
export function dressGeometry(g, look) {
  const n = g.attributes.position.count, c = new THREE.Color(look.color), col = new Float32Array(n * 3), s = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { col.set([c.r, c.g, c.b], i * 3); s.set([look.rough ?? 0.8, look.metal ?? 0, look.kind ?? 1, 1], i * 4); }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aSurf', new THREE.BufferAttribute(s, 4));
  return g;
}

/**
 * 4: ambient occlusion. The shapes are entered into a coarse grid of filled cells; from each vertex short rays test how
 * much of the open half-space is blocked. Runs once per vehicle, so it costs nothing while playing.
 */
export function bakeOcclusion(geometries, { cell = 0.13, reach = 1.1, ground = true } = {}) {
  const box = new THREE.Box3(); geometries.forEach(g => box.union(g.boundingBox)); box.expandByScalar(cell * 2);
  const o = box.min, s = box.getSize(new THREE.Vector3()), nx = Math.ceil(s.x / cell), ny = Math.ceil(s.y / cell), nz = Math.ceil(s.z / cell), grid = new Uint8Array(nx * ny * nz);
  const fill = (x, y, z) => { grid[Math.floor((x - o.x) / cell) + nx * (Math.floor((y - o.y) / cell) + ny * Math.floor((z - o.z) / cell))] = 1; };
  for (const g of geometries) {
    const p = g.attributes.position.array, ix = g.index.array;
    for (let i = 0; i < ix.length; i += 3) {
      const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3;
      const ab = Math.hypot(p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]), ac = Math.hypot(p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]);
      const n = Math.max(1, Math.ceil(Math.max(ab, ac) / (cell * 0.8)));
      for (let u = 0; u <= n; u++) for (let w = 0; w <= n - u; w++) { const s1 = u / n, s2 = w / n, s0 = 1 - s1 - s2; fill(p[a] * s0 + p[b] * s1 + p[c] * s2, p[a + 1] * s0 + p[b + 1] * s1 + p[c + 1] * s2, p[a + 2] * s0 + p[b + 2] * s1 + p[c + 2] * s2); }
    }
  }
  const dirs = []; for (let i = 0; i < 18; i++) { const y = 1 - (2 * (i + 0.5)) / 18, r = Math.sqrt(1 - y * y), a = i * 2.39996; dirs.push([Math.cos(a) * r, y, Math.sin(a) * r]); }
  const hit = (x, y, z) => { const i = Math.floor((x - o.x) / cell), j = Math.floor((y - o.y) / cell), k = Math.floor((z - o.z) / cell); return i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz && grid[i + nx * (j + ny * k)]; };
  for (const g of geometries) {
    const p = g.attributes.position.array, n = g.attributes.normal.array, sf = g.attributes.aSurf.array;
    for (let v = 0; v < p.length / 3; v++) {
      const x = p[v * 3], y = p[v * 3 + 1], z = p[v * 3 + 2], a = n[v * 3], b = n[v * 3 + 1], c = n[v * 3 + 2]; let open = 0, all = 0;
      for (const [dx, dy, dz] of dirs) {
        const w = a * dx + b * dy + c * dz; if (w < 0.12) continue; all += w; let free = w;
        for (let t = cell * 1.3; t < reach; t += cell) {
          const px = x + a * cell * 0.9 + dx * t, py = y + b * cell * 0.9 + dy * t, pz = z + c * cell * 0.9 + dz * t;
          if ((ground && py < 0) || hit(px, py, pz)) { free = w * Math.min(1, t / reach) * 0.7; break; }
        }
        open += free;
      }
      sf[v * 4 + 3] = all ? 0.22 + 0.78 * Math.pow(open / all, 1.15) : 1;
    }
  }
}

/** Smooth noise at any point, for shaping the ground (0 to 1). */
const G = lattice(97);
export const noise2 = (x, y) => valueNoise(G, x + 512, y + 512, 1024);
