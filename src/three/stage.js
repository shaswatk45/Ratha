// RATHA — 3D stage: technical-illustration renderer, paper-grid floor, orbit camera,
// CSS2D callout layer, picking and camera tweening.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';

const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const isNight = () => document.documentElement.dataset.theme === 'night';

function gridMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uMinor: { value: new THREE.Color('#b8ae92') }, uMajor: { value: new THREE.Color('#7a6e4a') }, uFade: { value: 18 }, uAlpha: { value: 1 } },
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform vec3 uMinor; uniform vec3 uMajor; uniform float uFade; uniform float uAlpha; varying vec3 vW;
      float line(vec2 p, float s){ vec2 g = abs(fract(p/s - 0.5) - 0.5) / fwidth(p/s); return 1.0 - min(min(g.x,g.y),1.0); }
      void main(){ float d = length(vW.xz); float fade = 1.0 - smoothstep(uFade*0.35, uFade, d);
        float mi = line(vW.xz, 0.5) * 0.35; float ma = line(vW.xz, 2.5) * 0.7;
        vec3 c = mix(uMinor, uMajor, step(mi, ma)); float a = max(mi, ma) * fade * uAlpha;
        if (a < 0.01) discard; gl_FragColor = vec4(c, a); }`,
  });
}

export function createStage(container, { ar = false, xr = false, floor = true, fov = 34, shadows = true, orbit = true } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  if (xr) renderer.xr.enabled = true;
  // setSize(..., false) below leaves CSS alone, so size the element here: without this, screens with
  // devicePixelRatio > 1 (phones, scaled laptops) show the canvas oversized and cropped.
  renderer.domElement.style.width = renderer.domElement.style.height = '100%';
  container.appendChild(renderer.domElement);

  const labels = new CSS2DRenderer();
  labels.domElement.style.cssText = 'position:absolute;inset:0;pointer-events:none;';
  container.appendChild(labels.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(fov, 1, 0.05, 400);
  camera.position.set(9, 5.5, 10);

  const hemi = new THREE.HemisphereLight(0xfff6e2, 0x5a5a3c, 1.15);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.1);
  sun.position.set(6, 12, 7);
  sun.castShadow = shadows;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xdfe7ff, 0.45);
  fill.position.set(-8, 4, -6);
  scene.add(fill);

  let grid = null, shadowPlane = null;
  if (floor) {
    grid = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), gridMaterial());
    grid.rotation.x = -Math.PI / 2; grid.position.y = 0.001; grid.renderOrder = -1;
    scene.add(grid);
  }
  shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: 0.22 }));
  shadowPlane.rotation.x = -Math.PI / 2; shadowPlane.receiveShadow = true;
  scene.add(shadowPlane);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enabled = orbit;
  controls.enableDamping = true; controls.dampingFactor = 0.08;
  controls.minDistance = 2; controls.maxDistance = 40; controls.maxPolarAngle = Math.PI * 0.495;
  controls.target.set(0, 1.1, 0);

  function applyTheme() {
    const night = isNight();
    if (grid) {
      grid.material.uniforms.uMinor.value.set(night ? '#3c4230' : '#c9bf9f');
      grid.material.uniforms.uMajor.value.set(night ? '#6e7a45' : '#8a7d55');
    }
    shadowPlane.material.opacity = night ? 0.45 : 0.22;
    hemi.intensity = night ? 0.8 : 1.15;
    hemi.groundColor.set(night ? 0x2a2e1e : 0x5a5a3c);
    if (!ar) scene.fog = new THREE.Fog(new THREE.Color(css('--paper') || '#EDE6D3'), 26, 60);
    emitTheme();
  }
  const themeFns = new Set();
  const emitTheme = () => themeFns.forEach(f => f(isNight()));
  const mo = new MutationObserver(applyTheme);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  applyTheme();

  // ---- resize ----
  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    if (!renderer.xr.isPresenting) renderer.setSize(w, h, false);
    labels.setSize(w, h);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  // ---- picking ----
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const pickables = [];
  function pick(ev) {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObjects(pickables, false).filter(h => h.object.visible && h.object.userData.pick !== false && h.object.material?.opacity !== 0);
    return hits[0] || null;
  }

  // ---- camera tween ----
  let tween = null;
  function flyTo(target, position, ms = 900) {
    tween = { t0: performance.now(), ms, fromT: controls.target.clone(), toT: target.clone(), fromP: camera.position.clone(), toP: position.clone() };
  }
  function frame(obj, { pad = 1.35, dir = null, ms = 900 } = {}) {
    const box = new THREE.Box3().setFromObject(obj);
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
    const radius = Math.max(0.35, s.length() / 2);
    // fit the narrower of the two view angles, so portrait phone screens don't crop the object
    const vHalf = THREE.MathUtils.degToRad(camera.fov / 2);
    const hHalf = Math.atan(Math.tan(vHalf) * camera.aspect);
    const dist = (radius * pad) / Math.sin(Math.min(vHalf, hHalf));
    const d = (dir || camera.position.clone().sub(controls.target)).normalize();
    flyTo(c, c.clone().add(d.multiplyScalar(dist)), ms);
  }

  // ---- loop ----
  const tickers = new Set();
  const clock = new THREE.Clock();
  let running = true, renderFn = null;
  renderer.setAnimationLoop((t, xrFrame) => {
    if (!running) return;
    const dt = Math.min(xr ? 0.1 : 0.05, clock.getDelta());
    if (tween) {
      const k = Math.min(1, (performance.now() - tween.t0) / tween.ms), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      controls.target.lerpVectors(tween.fromT, tween.toT, e);
      camera.position.lerpVectors(tween.fromP, tween.toP, e);
      if (k >= 1) tween = null;
    }
    if (orbit && !renderer.xr.isPresenting) controls.update();
    tickers.forEach(fn => fn(dt, t, xrFrame));
    if (renderFn && !renderer.xr.isPresenting) renderFn(scene, camera); else renderer.render(scene, camera);
    if (!renderer.xr.isPresenting && !renderFn) labels.render(scene, camera);
  });

  return {
    THREE, renderer, scene, camera, controls, labels, grid, shadowPlane, sun, pickables,
    pick, flyTo, frame, resize,
    setRender: fn => { renderFn = fn; if (!fn) resize(); },
    onTick: fn => { tickers.add(fn); return () => tickers.delete(fn); },
    onTheme: fn => { themeFns.add(fn); fn(isNight()); return () => themeFns.delete(fn); },
    isNight,
    dispose() {
      running = false;
      renderer.setAnimationLoop(null);
      ro.disconnect(); mo.disconnect(); controls.dispose();
      scene.traverse(o => { o.geometry?.dispose?.(); const m = o.material; (Array.isArray(m) ? m : m ? [m] : []).forEach(x => { x.map?.dispose?.(); x.dispose?.(); }); });
      renderer.dispose();
      renderer.domElement.remove(); labels.domElement.remove();
    },
  };
}
