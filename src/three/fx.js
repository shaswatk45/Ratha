// RATHA: smoke, dust, fire, sparks and explosions for the VR base.
// A particle is written once, at birth; the graphics chip works out where it is from its age, so hundreds cost almost nothing.
import * as THREE from 'three';
import { surfaceUniforms } from './surfaces.js';

const VERT = `
  attribute vec3 vel; attribute vec4 life; attribute vec4 tint;   // life: birth, length, first size, last size.  tint: colour, gravity
  uniform float uNow, uPx; varying vec4 vC; varying float vK, vSeed; varying vec2 vH;   // vH: height above the ground, size
  void main() {
    float age = uNow - life.x, k = age / life.y; vK = k; vSeed = fract(life.x * 7.31 + position.x);
    if (k < 0.0 || k > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
    vec3 p = position + vel * (1.0 - exp(-age * 1.4)) / 1.4; p.y += tint.w * age * age * 0.5; p.y = max(p.y, 0.03);
    vC = vec4(tint.rgb, 1.0); vec4 v = modelViewMatrix * vec4(p, 1.0); vH = vec2(p.y, mix(life.z, life.w, sqrt(k))); vC.a = smoothstep(0.5, 2.2, -v.z);
    gl_Position = projectionMatrix * v; gl_PointSize = clamp(uPx * mix(life.z, life.w, sqrt(k)) / max(0.2, -v.z), 0.0, 700.0);
  }`;
const SOFT = `uniform sampler2D uGrunge; uniform vec3 uLit; varying vec4 vC; varying float vK, vSeed; varying vec2 vH;
  void main() { vec2 q = gl_PointCoord - 0.5; float a = vSeed * 6.28 + vK * 0.8; vec2 r = mat2(cos(a), sin(a), -sin(a), cos(a)) * q;
    float n = texture2D(uGrunge, r * 0.42 + vSeed).r, m = smoothstep(0.5, 0.08, length(q)) * smoothstep(0.22, 0.75, n + 0.25 * (1.0 - vK));
    float alpha = m * smoothstep(0.0, 0.08, vK) * (1.0 - vK) * 0.62 * vC.a * smoothstep(0.0, 0.3 + vH.y * 0.12, vH.x - q.y * vH.y); if (alpha < 0.01) discard;
    gl_FragColor = vec4(vC.rgb * uLit * (0.72 + 0.5 * (0.5 - q.y)), alpha); }`;
const HOT = `varying vec4 vC; varying float vK, vSeed; void main() { float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(vC.rgb * a * a * (1.0 - vK * vK), 1.0); }`;

class System {
  constructor(max, frag, additive, uniforms) {
    const g = this.g = new THREE.BufferGeometry(), at = (n, k) => { const a = new THREE.BufferAttribute(new Float32Array(max * k), k); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a.array; };
    this.p = at('position', 3); this.v = at('vel', 3); this.l = at('life', 4); this.c = at('tint', 4); for (let i = 0; i < max; i++) this.l[i * 4] = -999, this.l[i * 4 + 1] = 1;
    this.max = max; this.i = 0; this.dirty = false;
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms, vertexShader: VERT, fragmentShader: frag }));
    this.points.frustumCulled = false; this.points.renderOrder = additive ? 34 : 33;
  }
  add(now, x, y, z, vx, vy, vz, len, s0, s1, r, g, b, grav) {
    const i = this.i; this.i = (i + 1) % this.max; this.p.set([x, y, z], i * 3); this.v.set([vx, vy, vz], i * 3); this.l.set([now, len, s0, s1], i * 4); this.c.set([r, g, b, grav], i * 4); this.dirty = true;
  }
  flush() { if (!this.dirty) return; this.dirty = false; for (const n of ['position', 'vel', 'life', 'tint']) this.g.attributes[n].needsUpdate = true; }
}

export function createFx(scene) {
  const now = { value: 0 }, px = { value: 800 }, lit = { value: new THREE.Color(1, 1, 1) };
  const soft = new System(700, SOFT, false, { uNow: now, uPx: px, uGrunge: surfaceUniforms().uGrunge, uLit: lit }), hot = new System(500, HOT, true, { uNow: now, uPx: px });
  scene.add(soft.points, hot.points);
  const R = a => (Math.random() - 0.5) * 2 * a, t = () => now.value;
  const flashes = [], flashGeo = new THREE.SphereGeometry(1, 12, 8);
  const fx = {
    lit: lit.value, points: [soft.points, hot.points],
    update(dt, height) { now.value += dt; px.value = height; soft.flush(); hot.flush(); for (let i = flashes.length - 1; i >= 0; i--) { const f = flashes[i]; f.t += dt; const k = f.t / f.len; if (k >= 1) { scene.remove(f.m); f.m.material.dispose(); flashes.splice(i, 1); } else { f.m.scale.setScalar(f.size * (0.4 + k)); f.m.material.color.setRGB(9, 5, 2).multiplyScalar((1 - k) ** 2); } } },
    dust(p, power = 1, vx = 0, vz = 0) { soft.add(t(), p.x + R(0.5), p.y + 0.15, p.z + R(0.5), vx + R(0.8), 0.5 + Math.random() * 0.9, vz + R(0.8), 2.2 + Math.random() * 1.6, 0.8 * power, 4.2 * power, 0.50, 0.38, 0.24, 0.05); },
    exhaust(p) { soft.add(t(), p.x, p.y, p.z, R(0.3), 1.2 + Math.random() * 0.5, R(0.3), 1.8, 0.25, 1.4, 0.13, 0.12, 0.105, 0.25); },
    smoke(p, power = 1) { soft.add(t(), p.x + R(0.3), p.y, p.z + R(0.3), R(0.5), 1.6 + Math.random(), R(0.5), 3.6, 0.7 * power, 4 * power, 0.075, 0.07, 0.065, 0.35); },
    fire(p, power = 1) { hot.add(t(), p.x + R(0.45 * power), p.y + R(0.1), p.z + R(0.45 * power), R(0.25), 1.5 + Math.random() * 1.4, R(0.25), 0.55 + Math.random() * 0.4, 1.1 * power, 0.25 * power, 2.6, 0.95, 0.18, 0.8); },
    foam(p, d) { soft.add(t(), p.x, p.y, p.z, d.x * 7 + R(0.7), d.y * 7 + R(0.7), d.z * 7 + R(0.7), 0.9, 0.12, 1.3, 0.5, 0.51, 0.52, -0.6); },
    sparks(p, n = 5) { for (let i = 0; i < n; i++) hot.add(t(), p.x, p.y, p.z, R(2.6), 1 + Math.random() * 3, R(2.6), 0.35 + Math.random() * 0.45, 0.05, 0.02, 5, 3.2, 1.3, -7); hot.add(t(), p.x, p.y, p.z, 0, 0, 0, 0.07, 0.8, 0.5, 2.2, 2.8, 3.6, 0); },
    streak(p, vx) { soft.add(t(), p.x, p.y, p.z, vx, R(0.4), R(2), 1.6, 2.5, 7, 0.55, 0.40, 0.24, 0); },
    flash(p, size, len = 0.16) { const m = new THREE.Mesh(flashGeo, new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); m.position.copy(p); m.layers.enable(2); scene.add(m); flashes.push({ m, size, len, t: 0 }); },
    /** Muzzle blast along `d`. */
    shot(p, d) { fx.flash(p, 1.5, 0.12); for (let i = 0; i < 16; i++) { const k = 3 + Math.random() * 13; soft.add(t(), p.x + d.x, p.y + d.y, p.z + d.z, d.x * k + R(2), d.y * k + 0.5 + R(1), d.z * k + R(2), 1.6 + Math.random(), 0.9, 4.2, 0.52, 0.47, 0.40, 0.2); } for (let i = 0; i < 10; i++) hot.add(t(), p.x, p.y, p.z, d.x * 22 + R(3), d.y * 22 + R(3), d.z * 22 + R(3), 0.18, 1.6, 0.4, 6, 3, 0.9, 0); for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283; soft.add(t(), p.x, 0.2, p.z, Math.cos(a) * 7, 0.6, Math.sin(a) * 7, 1.9, 1.2, 5, 0.50, 0.38, 0.24, 0); } },
    explosion(p, power = 1) { fx.flash(p, 5 * power, 0.22); for (let i = 0; i < 26; i++) soft.add(t(), p.x + R(1), p.y + 0.4, p.z + R(1), R(7 * power), 3 + Math.random() * 13 * power, R(7 * power), 2.4 + Math.random() * 2, 1.8 * power, 8 * power, i % 3 ? 0.42 : 0.1, i % 3 ? 0.32 : 0.09, i % 3 ? 0.2 : 0.08, -1.2); for (let i = 0; i < 22; i++) hot.add(t(), p.x, p.y + 0.5, p.z, R(9 * power), 3 + Math.random() * 10 * power, R(9 * power), 0.4 + Math.random() * 0.7, 2.4 * power, 0.4, 5, 2.1, 0.5, -5); },
  };
  return fx;
}
