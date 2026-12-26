// See-through view for a phone in a headset whose front is open: the room through the phone's camera, once for each eye,
// with 3D things standing in it.
//
//   openArcore   Chrome's WebXR AR session (ARCore). It knows where the phone is and where the floor is, so the wearer can walk round
//                what was placed. Chrome itself would show one picture over the whole screen; reading the camera picture
//                ("camera-access") lets the page draw it twice instead.
//   openCamera   without that: the plain camera and the motion sensor. Turning the head works, walking does not.
//   createRoom   the camera picture is thrown onto a shell with a flat floor and round walls, so the floor has the right depth in both
//                eyes. The picture of a phone camera is only a third as high as what an eye sees through the lens; what was seen
//                before stays painted on the shell, darker, around the live picture.
//   createEyes   draws a scene for both eyes, whichever way round the phone hangs in the headset.
//
// Everything here is in real metres: x right, y up. A source calls back with a frame:
//   { dt, tracked, pose: Matrix4 of the camera, camVP: Matrix4 room -> camera picture, texture, hit: { point, result } | null }
import * as THREE from 'three';
import { defaultSep, headQuaternion } from './headset.js';

const rad = THREE.MathUtils.degToRad;

export async function arcoreReady() {
  try { return !!(window.isSecureContext && navigator.xr && window.XRWebGLBinding && await navigator.xr.isSessionSupported('immersive-ar')); } catch { return false; }
}

// ---------- the phone knows where it is ----------
/** Must be called straight from a tap. `root` stays usable on top of the picture (DOM overlay). */
export async function openArcore(renderer, { root, scale = 1, onFrame, onPress, onRelease, onEnd }) {
  const session = await navigator.xr.requestSession('immersive-ar', { requiredFeatures: ['hit-test', 'camera-access'], optionalFeatures: ['local-floor', 'anchors', 'dom-overlay'], domOverlay: { root } });
  let over = false, hitSource = null; const gl = renderer.getContext();
  session.addEventListener('end', () => { over = true; hitSource = null; renderer.setRenderTarget(null); onEnd?.(); });
  try {
    await gl.makeXRCompatible();
    const layer = new XRWebGLLayer(session, gl, { antialias: true, alpha: true, depth: true, stencil: false, framebufferScaleFactor: scale });
    await session.updateRenderState({ baseLayer: layer, depthNear: 0.05, depthFar: 60 });
    const space = await session.requestReferenceSpace('local-floor').catch(() => session.requestReferenceSpace('local'));
    const viewer = await session.requestReferenceSpace('viewer'); hitSource = await session.requestHitTestSource({ space: viewer }); if (over) throw new Error('AR was closed again');
    const binding = new XRWebGLBinding(session, gl), picture = new THREE.ExternalTexture(null), W = layer.framebufferWidth, H = layer.framebufferHeight;
    const target = new THREE.WebGLRenderTarget(W, H, { format: THREE.RGBAFormat, type: THREE.UnsignedByteType, colorSpace: renderer.outputColorSpace, stencilBuffer: false });
    target.isXRRenderTarget = true; renderer.setRenderTargetFramebuffer(target, layer.framebuffer);   // the screen belongs to the session now

    const f = { dt: 0, tracked: false, pose: new THREE.Matrix4(), camVP: new THREE.Matrix4(), texture: null, size: new THREE.Vector2(1920, 1080), hit: null }, view = new THREE.Matrix4(), up = new THREE.Vector3(); let last = 0;
    const step = (t, frame) => {
      if (over) return; session.requestAnimationFrame(step);
      f.dt = Math.min(0.1, last ? (t - last) / 1000 : 0.016); last = t; f.hit = null; f.texture = null;
      const seen = frame.getViewerPose(space), v = seen?.views[0]; f.tracked = !!v && !seen.emulatedPosition;
      if (v) {
        f.pose.fromArray(v.transform.matrix); f.camVP.fromArray(v.projectionMatrix).multiply(view.fromArray(v.transform.inverse.matrix));
        if (v.camera) { picture.sourceTexture = binding.getCameraImage(v.camera); f.texture = picture; f.size.set(v.camera.width, v.camera.height); }   // valid for this frame only
        for (const r of hitSource ? frame.getHitTestResults(hitSource) : []) {   // the nearest level surface
          const p = r.getPose(space); if (!p) continue; const m = p.transform.matrix; up.set(m[4], m[5], m[6]); if (up.normalize().y < 0.85) continue;
          f.hit = { point: new THREE.Vector3(m[12], m[13], m[14]), result: r }; break;
        }
      }
      f.frame = frame; onFrame(f); renderer.setRenderTarget(null);
    };
    session.addEventListener('selectstart', () => onPress?.()); session.addEventListener('selectend', () => onRelease?.());
    session.requestAnimationFrame(step);
    return {
      kind: 'arcore', target, W, H, cssLong: Math.max(screen.width, screen.height), space, walks: true,
      stop() { if (!over) session.end().catch(() => {}); target.dispose(); },
    };
  } catch (e) { if (!over) session.end().catch(() => {}); throw e; }
}

// ---------- plain camera and motion sensor ----------
const EYE = 1.5, HALF_LONG = Math.tan(rad(33));   // a phone's main camera sees about 66 degrees along its long side
export async function openCamera(renderer, { onFrame, onPress, onRelease, onDrag, video: ready = null }) {
  const video = ready || document.createElement('video');
  if (!ready) {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false });
    video.muted = video.playsInline = true; video.srcObject = stream; try { await video.play(); } catch (e) { stream.getTracks().forEach(t => t.stop()); throw e; }
  }
  const texture = new THREE.VideoTexture(video), canvas = renderer.domElement; texture.generateMipmaps = false;
  const f = { dt: 0, tracked: true, pose: new THREE.Matrix4(), camVP: new THREE.Matrix4(), texture: null, size: new THREE.Vector2(1280, 960), hit: null };
  const q = new THREE.Quaternion(), at = new THREE.Vector3(0, EYE, 0), one = new THREE.Vector3(1, 1, 1), e = new THREE.Euler(0, 0, 0, 'YXZ'), inv = new THREE.Matrix4(), dir = new THREE.Vector3(), past = [];
  let orient = null, over = false, last = 0, yaw = 0, pitch = -0.35, drag = null, pulled = 0, taken = 0;
  const onOrient = o => { if (o.alpha != null) orient = o; };
  const down = o => { drag = [o.clientX, o.clientY]; pulled = 0; onPress?.(); }, up = () => { if (drag) onRelease?.(); drag = null; }, lost = () => { if (drag) { onDrag?.(); onRelease?.(); } drag = null; };   // `lost`: the system took the touch away, that is no click
  const move = o => { if (!drag || orient) return; pulled += Math.hypot(o.clientX - drag[0], o.clientY - drag[1]); if (pulled > 6) onDrag?.(); yaw += (o.clientX - drag[0]) * 0.004; pitch = THREE.MathUtils.clamp(pitch + (o.clientY - drag[1]) * 0.004, -1.5, 1.5); drag = [o.clientX, o.clientY]; };   // on a laptop: drag to look
  addEventListener('deviceorientation', onOrient); canvas.addEventListener('pointerdown', down); addEventListener('pointerup', up); addEventListener('pointercancel', lost); addEventListener('pointermove', move);
  const onVideo = (_, m) => { if (over) return; taken = m.captureTime || performance.now() - 80; video.requestVideoFrameCallback(onVideo); }; video.requestVideoFrameCallback?.(onVideo);

  const step = t => {
    if (over) return; requestAnimationFrame(step); f.dt = Math.min(0.1, last ? (t - last) / 1000 : 0.016); last = t;
    if (!headQuaternion(orient, q)) q.setFromEuler(e.set(pitch, yaw, 0));
    f.pose.compose(at, q, one); past.push({ t: performance.now(), q: q.clone() }); if (past.length > 40) past.shift();
    // the picture is older than the sensor: it belongs where the head was when it was taken
    const when = taken || performance.now() - 80, old = past.findLast(p => p.t <= when) || past[0];
    const w = video.videoWidth || 4, h = video.videoHeight || 3, tx = w >= h ? HALF_LONG : (HALF_LONG * w) / h, ty = (tx * h) / w, n = 0.05;
    f.camVP.makePerspective(-tx * n, tx * n, ty * n, -ty * n, n, 60).multiply(inv.compose(at, old.q, one).invert()); f.texture = video.videoWidth ? texture : null; f.size.set(w, h);
    dir.set(0, 0, -1).applyQuaternion(q); f.hit = dir.y < -0.12 ? { point: dir.clone().multiplyScalar(EYE / -dir.y).add(at), result: null } : null;
    onFrame(f);
  };
  requestAnimationFrame(step);
  return {
    kind: 'camera', target: null, walks: false, get W() { return canvas.width; }, get H() { return canvas.height; }, get cssLong() { return Math.max(canvas.clientWidth, canvas.clientHeight); },
    stop() { over = true; video.srcObject?.getTracks().forEach(t => t.stop()); video.srcObject = null; texture.dispose(); removeEventListener('deviceorientation', onOrient); canvas.removeEventListener('pointerdown', down); removeEventListener('pointerup', up); removeEventListener('pointercancel', lost); removeEventListener('pointermove', move); },
  };
}

// ---------- the room around the wearer ----------
const FLOOR_R = 3.4, BEND = 0.7, WALL = 2.7, SIDES = 56;
/** Floor, bend, wall and ceiling from the middle outwards; the texture is the same shell pressed flat, so the floor stays a true plan. */
function shell() {
  const line = [[0, 0]]; for (let i = 1; i <= 8; i++) line.push([(FLOOR_R * i) / 8, 0]);
  for (let i = 1; i <= 6; i++) { const a = (i / 6) * (Math.PI / 2); line.push([FLOOR_R + BEND * Math.sin(a), BEND * (1 - Math.cos(a))]); }
  for (let i = 1; i <= 4; i++) line.push([FLOOR_R + BEND, BEND + ((WALL - BEND) * i) / 4]);
  for (let i = 1; i <= 7; i++) { const a = (i / 7) * (Math.PI / 2); line.push([(FLOOR_R + BEND) * Math.cos(a), WALL + 0.9 * Math.sin(a)]); }
  const far = [0]; for (let i = 1; i < line.length; i++) far.push(far[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1])); const all = far.at(-1), pos = [], uv = [], idx = [];
  line.forEach(([r, y], i) => { for (let k = 0; k <= SIDES; k++) { const a = (k / SIDES) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), d = (far[i] / all) * 0.5; pos.push(r * c, y, r * s); uv.push(0.5 + d * c, 0.5 + d * s); } });
  for (let i = 0; i < line.length - 1; i++) for (let k = 0; k < SIDES; k++) { const a = i * (SIDES + 1) + k, b = a + SIDES + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return g;
}

export function createRoom(renderer, { size = 2048 } = {}) {
  const memory = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false, generateMipmaps: false }), geo = shell();
  const u = { uCam: { value: null }, uMem: { value: memory.texture }, uCamVP: { value: new THREE.Matrix4() }, uAt: { value: new THREE.Vector3() }, uLive: { value: 0 }, uPast: { value: 0.55 }, uTexel: { value: new THREE.Vector2(1 / 1920, 1 / 1080) }, uCrisp: { value: 0.4 } };
  const look = new THREE.ShaderMaterial({
    uniforms: u, side: THREE.DoubleSide, depthTest: false, depthWrite: false, toneMapped: false, fog: false,
    vertexShader: 'uniform vec3 uAt; varying vec3 vP; varying vec2 vU; void main(){ vP = position + uAt; vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D uCam, uMem; uniform mat4 uCamVP; uniform vec3 uAt; uniform float uLive, uPast, uCrisp; uniform vec2 uTexel; varying vec3 vP; varying vec2 vU;
      // a phone camera is soft and the lens enlarges it: lift the edges, but never beyond what lies next to them, so no halos appear
      vec3 crisp(vec2 t){
        vec2 d = max(uTexel, 0.75 * fwidth(t)); vec3 c = texture2D(uCam, t).rgb, a = texture2D(uCam, t + vec2(d.x, 0.0)).rgb, b = texture2D(uCam, t - vec2(d.x, 0.0)).rgb, e = texture2D(uCam, t + vec2(0.0, d.y)).rgb, f = texture2D(uCam, t - vec2(0.0, d.y)).rgb;
        return clamp(c + uCrisp * (4.0 * c - a - b - e - f), min(c, min(min(a, b), min(e, f))) - 0.03, max(c, max(max(a, b), max(e, f))) + 0.03);
      }
      void main(){
        vec4 c = uCamVP * vec4(vP, 1.0); vec2 n = c.xy / max(c.w, 0.0001);
        float live = uLive * step(0.01, c.w) * (1.0 - smoothstep(0.955, 0.995, max(abs(n.x), abs(n.y))));
        vec4 m = texture2D(uMem, vU); vec3 past = m.rgb / max(m.a, 0.004); past = mix(vec3(dot(past, vec3(0.3, 0.59, 0.11))), past, 0.7) * uPast;
        vec2 g = abs(fract(vP.xz * 2.0) - 0.5); float line = (1.0 - smoothstep(0.0, 0.03, 0.5 - max(g.x, g.y))) * step(vP.y, uAt.y + 0.001);
        vec3 col = mix(vec3(0.075, 0.082, 0.055) + 0.05 * line, past, m.a);         // never seen yet: plain olive, with lines on the floor every half metre
        gl_FragColor = vec4(mix(col, crisp(clamp(n * 0.5 + 0.5, 0.0, 1.0)), live), 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, look); mesh.frustumCulled = false; mesh.renderOrder = -1000;
  // the same shell laid flat: puts the live picture into the memory
  const paint = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms: u, side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true, toneMapped: false, fog: false,
    vertexShader: 'uniform vec3 uAt; varying vec3 vP; void main(){ vP = position + uAt; gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0); }',
    fragmentShader: `uniform sampler2D uCam; uniform mat4 uCamVP; varying vec3 vP;
      void main(){ vec4 c = uCamVP * vec4(vP, 1.0); vec2 n = c.xy / max(c.w, 0.0001); float e = max(abs(n.x), abs(n.y)); if (c.w < 0.01 || e > 0.985) discard; gl_FragColor = vec4(texture2D(uCam, n * 0.5 + 0.5).rgb, 0.65 * (1.0 - smoothstep(0.86, 0.985, e))); }`,
  })); paint.frustumCulled = false;
  const flat = new THREE.Scene(), cam = new THREE.Camera(), clear = new THREE.Color(); flat.add(paint); let every = 3, n = 0, set = false;
  function wipe() { const a = renderer.getClearAlpha(); renderer.getClearColor(clear); renderer.setRenderTarget(memory); renderer.setClearColor(0, 0); renderer.clear(true, false, false); renderer.setRenderTarget(null); renderer.setClearColor(clear, a); }
  return {
    mesh, uniforms: u, set paintEvery(v) { every = v; },
    /** Keeps the shell round the wearer with its floor at the height of the real one. */
    settle(eye, floorY) {
      const at = u.uAt.value; if (set && Math.hypot(eye.x - at.x, eye.z - at.z) < FLOOR_R - 0.5 && Math.abs(floorY - at.y) < 0.02) return;
      const fresh = !set || Math.hypot(eye.x - at.x, eye.z - at.z) >= FLOOR_R - 0.5 || Math.abs(floorY - at.y) > 0.12;   // a small correction keeps what was painted
      if (fresh) { at.set(eye.x, floorY, eye.z); wipe(); set = true; } else at.y = floorY; mesh.position.copy(at);
    },
    update(f) {
      u.uCam.value = f.texture; u.uCamVP.value.copy(f.camVP); u.uLive.value = f.texture ? 1 : 0; u.uTexel.value.set(1 / f.size.x, 1 / f.size.y);
      if (!f.texture || !f.tracked || n++ % every) return; const auto = renderer.autoClear; renderer.autoClear = false; renderer.setRenderTarget(memory); renderer.render(flat, cam); renderer.setRenderTarget(null); renderer.autoClear = auto;
    },
    forget() { set = false; },
    dispose() { memory.dispose(); geo.dispose(); look.dispose(); paint.material.dispose(); },
  };
}

// ---------- two eyes ----------
/** cfg: sep = distance of the two pictures in CSS pixels, fov = angle of view through the lens, zoom = how much larger the world is shown,
 *  mono = one picture over the whole window, for a computer screen. */
export function createEyes(renderer, cfg) {
  const eyes = [new THREE.PerspectiveCamera(), new THREE.PerspectiveCamera()]; eyes.forEach(e => (e.matrixAutoUpdate = e.matrixWorldAutoUpdate = false));
  const clear = new THREE.Color(), turn = new THREE.Matrix4(), side = new THREE.Matrix4(), size = new THREE.Vector4(); let angle = null;
  const layout = src => { const css = src.cssLong, sep = THREE.MathUtils.clamp(cfg.sep ?? defaultSep(css, src.kind === 'arcore' ? 1 : undefined), css * 0.25, css * 0.75); return { css, sep, k: Math.max(src.W, src.H) / css, vw: Math.min(sep, css - sep) }; };

  /** The screen may stand upright while the phone lies sideways in the headset, either way round: gravity tells. */
  function rollOf(src, pose) {
    if (cfg.mono) return (angle = 0);
    const m = pose.elements, wide = src.W >= src.H, lean = wide ? m[5] : m[1];   // how far the screen's up (or right) points to the sky
    if (angle === null || (wide ? Math.abs(Math.sin(angle)) > 0.5 : Math.abs(Math.cos(angle)) > 0.5)) angle = wide ? (lean < 0 ? Math.PI : 0) : lean < 0 ? Math.PI / 2 : -Math.PI / 2;
    else if (Math.abs(lean) > 0.35) angle = wide ? (lean < 0 ? Math.PI : 0) : lean < 0 ? Math.PI / 2 : -Math.PI / 2;
    return angle;
  }
  /** `to` = matrix from room metres to the scene. Returns the pose of the head with the picture upright. */
  function head(src, pose, out) { return out.copy(pose).multiply(turn.makeRotationZ(rollOf(src, pose))); }

  /** `solid` 0 leaves the ground clear: Chrome's own camera picture lies behind an AR session. */
  function render(scene, src, headPose, to, solid = 1) {
    const { k, sep, vw } = layout(src), { W, H } = src, short = cfg.mono ? H : Math.min(W, H), long = cfg.mono ? W : vw * k, c = Math.cos(angle), s = Math.sin(angle), rt = src.target, pr = renderer.getPixelRatio();
    const port = (x, y, w, h) => { size.set(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); if (rt) { rt.viewport.copy(size); rt.scissor.copy(size); rt.scissorTest = true; renderer.setRenderTarget(rt); } else { size.divideScalar(pr); renderer.setRenderTarget(null); renderer.setViewport(size); renderer.setScissor(size); renderer.setScissorTest(true); } };
    const auto = renderer.autoClear, alpha = renderer.getClearAlpha(); renderer.getClearColor(clear);
    port(0, 0, W, H); renderer.setClearColor(0x000000, solid); renderer.clear(); renderer.autoClear = false;
    (cfg.mono ? [0] : [-1, 1]).forEach((o, i) => {
      const e = eyes[i]; e.near = 0.05; e.far = 60; e.fov = (2 * Math.atan(Math.tan(rad(cfg.fov / 2)) / cfg.zoom) * 180) / Math.PI; e.aspect = long / short; e.updateProjectionMatrix();
      e.projectionMatrix.premultiply(turn.makeRotationZ(angle)); e.projectionMatrixInverse.copy(e.projectionMatrix).invert();
      e.matrixWorld.multiplyMatrices(to, headPose).multiply(side.makeTranslation((o * cfg.ipd) / 2, 0, 0)); e.matrixWorldInverse.copy(e.matrixWorld).invert();   // with the scale of the scene, which three.js would drop
      const w = Math.abs(c) * long + Math.abs(s) * short, h = Math.abs(s) * long + Math.abs(c) * short, x = W / 2 + (o * sep * k * c) / 2, y = H / 2 + (o * sep * k * s) / 2;
      port(x - w / 2, y - h / 2, w, h); renderer.render(scene, e);
    });
    if (!cfg.mono) { const t = k * 2, c2 = Math.abs(c), s2 = Math.abs(s); port(W / 2 - (t * c2 + W * s2) / 2, H / 2 - (H * c2 + t * s2) / 2, t * c2 + W * s2, H * c2 + t * s2); renderer.setClearColor(0x000000, 1); renderer.clear(); }   // a thin black line between the two
    renderer.autoClear = auto; renderer.setClearColor(clear, alpha); if (!rt) renderer.setScissorTest(false);
  }
  return { cfg, layout, head, render, eyes, get angle() { return angle; } };
}
