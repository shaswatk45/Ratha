// §08 VR Maintenance Bay — walk a 1:1 hangar with the whole fleet.
//   • WebXR immersive-vr (headset): controller rays, select = inspect, select on floor = teleport
//   • Phone headset (Cardboard / VR Box): lens-aligned stereo, gyroscope head tracking, look-to-select,
//     look at a floor ring to walk, look down for the menu; headset button, Bluetooth remote or gamepad act at once
//   • Desktop: pointer-lock mouse-look + WASD walk, click to inspect
// Scenario: free inspection, or the walk-around fault drill (no AI heat, crew complaint only).
import * as THREE from 'three';
import { el, icon, esc, $, isPhone, healthHex } from '../core/dom.js';
import { state, on } from '../core/state.js';
import { go } from '../core/router.js';
import { toast } from '../core/ui.js';
import { registerVoice, speak } from '../core/voice.js';
import { createStage } from '../three/stage.js';
import { VehicleModel, COMP_NUM } from '../three/vehicle.js';
import { FLEET, VEHICLE_TYPES, COMPONENTS, COMPONENT_BY_ID, FAULTS, FAULT_BY_ID } from '../../shared/catalog.js';
import { SYMPTOMS, PRIORS } from '../../shared/knowledge.js';
import { DX_FAULTS, oracle } from '../../shared/diagnosis.js';
import { recordAttempt } from '../features/training.js';
import { createHeadsetRenderer, defaultSep } from '../xr/headset.js';

const BAYS = [{ type: 'APC', x: -11 }, { type: 'MBT', x: 0 }, { type: 'TRK', x: 11 }];
const EYE = 1.65;
const STATUS_HEX = { FMC: '#3F7A3A', PMC: '#D99A1E', NMC: '#C2361F' };

// ---------- canvas-textured panels ----------
function canvasPanel(w, h, pxPerM = 320) {
  const c = document.createElement('canvas'); c.width = Math.round(w * pxPerM); c.height = Math.round(h * pxPerM);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false }));
  return { c, g: c.getContext('2d'), tex, mesh, s: pxPerM / 100 };
}
const F = (g, size, fam = 'Barlow Condensed', weight = 600) => (g.font = `${weight} ${size}px "${fam}"`);
function wrap(g, text, x, y, maxW, lh) {
  const words = String(text).split(' '); let line = '';
  for (const w of words) { const t = line ? line + ' ' + w : w; if (g.measureText(t).width > maxW && line) { g.fillText(line, x, y); y += lh; line = w; } else line = t; }
  if (line) g.fillText(line, x, y);
  return y + lh;
}
function plate(g, W, H, dark = false) {
  g.clearRect(0, 0, W, H);
  g.fillStyle = dark ? 'rgba(20,23,15,.94)' : '#F6F1E3'; g.fillRect(0, 0, W, H);
  g.strokeStyle = dark ? 'rgba(230,222,198,.35)' : '#1E2117'; g.lineWidth = 4; g.strokeRect(8, 8, W - 16, H - 16);
  g.fillStyle = '#E8571B';
  [[8, 8], [W - 8, 8], [8, H - 8], [W - 8, H - 8]].forEach(([x, y]) => { g.fillRect(x - 3, y - 3, 30 * Math.sign(W / 2 - x) || 30, 6); g.fillRect(x - 3, y - 3, 6, 30 * Math.sign(H / 2 - y) || 30); });
}

function drawBoard(p, v, assist) {
  const { c, g } = p, W = c.width, H = c.height;
  plate(g, W, H);
  g.fillStyle = '#4D5A2B'; g.fillRect(8, 8, W - 16, 74);
  g.fillStyle = '#EDE6D3'; F(g, 46, 'Big Shoulders Stencil Display', 800); g.fillText(v ? v.name.toUpperCase() : '—', 28, 62);
  F(g, 26, 'IBM Plex Mono', 500); g.textAlign = 'right'; g.fillText(v ? VEHICLE_TYPES[v.type].name.toUpperCase() : '', W - 28, 58); g.textAlign = 'left';
  if (!v) return (p.tex.needsUpdate = true);
  if (!assist) {
    g.fillStyle = '#1E2117'; F(g, 30, 'Barlow', 500);
    wrap(g, 'Telemetry hidden for this drill. Inspect the vehicle using the crew complaint on the job card.', 28, 140, W - 56, 40);
    return (p.tex.needsUpdate = true);
  }
  g.fillStyle = STATUS_HEX[v.status] || '#555'; g.fillRect(28, 104, 150, 56);
  g.fillStyle = '#fff'; F(g, 40, 'Barlow Condensed', 700); g.fillText(v.status, 56, 146);
  g.fillStyle = '#1E2117'; F(g, 28, 'IBM Plex Mono', 500);
  g.fillText(`HULL ${v.hull} · ${Math.round(v.hours)} h`, 200, 142);
  const row = (y, lab, val, frac, col) => {
    F(g, 24, 'Barlow Condensed', 600); g.fillStyle = '#5E604A'; g.fillText(lab.toUpperCase(), 28, y);
    F(g, 40, 'Barlow Condensed', 700); g.fillStyle = '#1E2117'; g.fillText(val, 28, y + 42);
    g.fillStyle = '#D8CFB5'; g.fillRect(260, y + 12, W - 300, 22); g.fillStyle = col; g.fillRect(260, y + 12, (W - 300) * Math.max(0, Math.min(1, frac)), 22);
  };
  row(210, 'Health index', `${Math.round(v.hi * 100)}%`, v.hi, healthHex(v.hi));
  row(300, 'Remaining useful life', v.rul ? `${Math.round(v.rul.mean)} h` : 'No fault', v.rul ? v.rul.mean / 300 : 1, '#4D5A2B');
  F(g, 24, 'Barlow Condensed', 600); g.fillStyle = '#5E604A'; g.fillText('AI DIAGNOSIS', 28, 400);
  F(g, 34, 'Barlow', 600); g.fillStyle = v.top === 'NOM' ? '#3F7A3A' : '#C2361F';
  wrap(g, v.top === 'NOM' ? 'No degradation pattern' : `${FAULT_BY_ID[v.top].name} · ${Math.round(v.topProb * 100)}%`, 28, 442, W - 56, 40);
  g.fillStyle = '#8A8970'; F(g, 20, 'IBM Plex Mono', 500); g.fillText(`ANOMALY ${v.anomaly.score.toFixed(1)}${v.anomaly.alarm ? ' · ALARM' : ''}`, 28, H - 30);
  p.tex.needsUpdate = true;
}

function drawInfo(p, info) {
  const { c, g } = p, W = c.width, H = c.height;
  plate(g, W, H, true);
  if (!info) return (p.tex.needsUpdate = true);
  g.fillStyle = '#E8571B'; F(g, 24, 'IBM Plex Mono', 500); g.fillText(info.kicker, 30, 56);
  g.fillStyle = '#EFE8D2'; F(g, 48, 'Big Shoulders Stencil Display', 800); g.fillText(info.title.toUpperCase(), 30, 112);
  g.fillStyle = '#C9C3A4'; F(g, 28, 'Barlow', 500);
  let y = wrap(g, info.body, 30, 160, W - 60, 36);
  if (info.health != null) {
    g.fillStyle = 'rgba(230,222,198,.15)'; g.fillRect(30, y, W - 60, 22);
    g.fillStyle = healthHex(info.health); g.fillRect(30, y, (W - 60) * info.health, 22);
    g.fillStyle = '#EFE8D2'; F(g, 24, 'IBM Plex Mono', 500); g.fillText(`HEALTH ${Math.round(info.health * 100)}%`, 30, y + 56);
    y += 70;
  }
  if (info.foot) { g.fillStyle = info.footColor || '#A6A488'; F(g, 30, 'Barlow Condensed', 700); wrap(g, info.foot, 30, Math.max(y + 10, H - 70), W - 60, 34); }
  p.tex.needsUpdate = true;
}

export async function mount(page, { query = {} } = {}) {
  page.innerHTML = `<div class="xr" data-root>
    <div class="xr-vp" data-vp></div>
    <div class="xr-top"><button class="btn icon sm" data-back>${icon('arrow-left', 'sm')}</button><span class="ttl">VR Maintenance Bay</span><span class="tag signal hidden" data-modetag></span><span class="sp"></span>
      <div class="seg" data-scn><button data-s="free" class="on">Free inspection</button><button data-s="drill">Fault drill</button></div></div>
    <div class="xr-center" data-center></div>
    <div class="vr-hud hidden" data-cross></div>
    <div class="vr-panel hidden" data-panel></div>
    <div class="xr-bottom" data-bottom style="pointer-events:none"><div class="row wrap" style="gap:6px;pointer-events:auto" data-acts></div><div class="mono" style="font-size:11px;color:#A6A488" data-help></div></div>
  </div>`;
  const root = $('[data-root]', page), vp = $('[data-vp]', page);

  // ---------- scene ----------
  const stage = createStage(vp, { xr: true, floor: true, orbit: false, fov: 70 });
  const { scene, camera, renderer } = stage;
  camera.position.set(0, EYE, 13); camera.lookAt(0, 1.4, 0);
  scene.background = new THREE.Color(0x2a2d22);
  scene.fog = new THREE.Fog(0x2a2d22, 30, 70);
  Object.assign(stage.sun.shadow.camera, { left: -22, right: 22, top: 14, bottom: -14, far: 60 });
  stage.sun.position.set(4, 18, 9); stage.sun.shadow.camera.updateProjectionMatrix();
  stage.onTheme(() => { scene.background.set(0x2a2d22); scene.fog = new THREE.Fog(0x2a2d22, 30, 70); });

  const world = new THREE.Group(); scene.add(world);
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x8e8a78, roughness: 0.95 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(46, 34), floorMat);
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; floor.userData.floor = true; world.add(floor);
  stage.grid.position.y = 0.004; stage.grid.material.uniforms.uFade.value = 24;
  const paint = new THREE.MeshBasicMaterial({ color: 0xE8C21B });
  BAYS.forEach(b => { [-2.3, 2.3].forEach(z => { const l = new THREE.Mesh(new THREE.PlaneGeometry(9.5, 0.12), paint); l.rotation.x = -Math.PI / 2; l.position.set(b.x, 0.006, z); world.add(l); }); [-4.75, 4.75].forEach(dx => { const l = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 4.6), paint); l.rotation.x = -Math.PI / 2; l.position.set(b.x + dx, 0.006, 0); world.add(l); }); });
  // walls, pillars, light strips
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x5b5f47, roughness: 1 });
  const back = new THREE.Mesh(new THREE.PlaneGeometry(46, 10), wallMat); back.position.set(0, 5, -9); world.add(back);
  [-23, 23].forEach(x => { const w = new THREE.Mesh(new THREE.PlaneGeometry(34, 10), wallMat); w.position.set(x, 5, 8); w.rotation.y = -Math.sign(x) * Math.PI / 2; world.add(w); });
  const pillarMat = new THREE.MeshStandardMaterial({ color: 0x3b3f2c, roughness: 0.8 });
  [-16.5, -5.5, 5.5, 16.5].forEach(x => { const p = new THREE.Mesh(new THREE.BoxGeometry(0.5, 10, 0.5), pillarMat); p.position.set(x, 5, -8.7); p.castShadow = true; world.add(p); });
  const stripMat = new THREE.MeshBasicMaterial({ color: 0xfff3d6 });
  BAYS.forEach(b => { const s = new THREE.Mesh(new THREE.BoxGeometry(6, 0.08, 0.3), stripMat); s.position.set(b.x, 8.6, 0); world.add(s); });
  const banner = canvasPanel(16, 1.6, 120);
  const drawBanner = () => {
    banner.g.fillStyle = '#2B3319'; banner.g.fillRect(0, 0, banner.c.width, banner.c.height);
    banner.g.fillStyle = '#EDE6D3'; F(banner.g, 130, 'Big Shoulders Stencil Display', 800); banner.g.textAlign = 'center';
    banner.g.fillText('MAINTENANCE BAY 3 · RATHA', banner.c.width / 2, 150); banner.tex.needsUpdate = true;
  };
  drawBanner();
  // canvas text needs the web fonts loaded first; repaint every canvas panel once they are
  Promise.all(['800 40px "Big Shoulders Stencil Display"', '700 40px "Barlow Condensed"', '500 30px "Barlow"', '500 24px "IBM Plex Mono"'].map(f => document.fonts.load(f))).then(() => { drawBanner(); refreshBoards(); jobCard(); }).catch(() => {});
  banner.mesh.position.set(0, 7.2, -8.95); world.add(banner.mesh);
  // tool chests
  const chestMat = new THREE.MeshStandardMaterial({ color: 0xA63A1F, roughness: 0.6, metalness: 0.3 });
  [[-16.5, -7.6], [5.5, -7.6], [16.8, -7.6]].forEach(([x, z]) => { const ch = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.1, 0.7), chestMat); ch.position.set(x, 0.55, z); ch.castShadow = true; world.add(ch); });

  // vehicles + boards
  const asked = FLEET.find(v => v.id === query.vehicle);   // sent from the laptop
  const pickFleet = type => {
    if (asked?.type === type) return asked.id;
    const vs = (state.fleet?.vehicles || []).filter(v => v.type === type).sort((a, b) => a.hi - b.hi);
    return vs[0]?.id || FLEET.find(v => v.type === type).id;
  };
  const bays = BAYS.map((b, i) => {
    const vid = pickFleet(b.type), f = FLEET.find(v => v.id === vid);
    const model = new VehicleModel(b.type, { hullNo: f.hull });
    model.root.position.set(b.x, 0, 0); model.root.rotation.y = -Math.PI / 2 + (i - 1) * 0.08;
    model.root.traverse(o => { if (o.isMesh) o.castShadow = true; });
    world.add(model.root);
    const board = canvasPanel(2.2, 1.6, 300);
    board.mesh.position.set(b.x + 3.6, 2.0, 3.2); board.mesh.rotation.y = -0.35;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.3), pillarMat); post.position.set(b.x + 3.6, 0.65, 3.18); world.add(post);
    world.add(board.mesh);
    return { ...b, vid, model, board };
  });
  const allPickables = () => bays.flatMap(b => b.model.pickables);

  const info = canvasPanel(1.6, 1.1, 300);
  info.mesh.visible = false; scene.add(info.mesh);

  // ---------- state ----------
  const S = { mode: null, scenario: 'free', heat: true, selected: null, drill: null, focus: asked ? BAYS.findIndex(b => b.type === asked.type) : 1 };
  const fleetV = id => state.fleet?.vehicles.find(v => v.id === id);
  function refreshBoards() {
    bays.forEach(b => {
      const v = fleetV(b.vid);
      drawBoard(b.board, v, S.scenario !== 'drill');
      b.model.setHeat(S.heat && S.scenario !== 'drill' && v ? v.health : null);
      if (S.selected?.bay === b) b.model.highlight([S.selected.comp]);
    });
  }

  // ---------- selection ----------
  function select(hit) {
    const obj = hit?.object, comp = obj?.userData.comp;
    const bay = bays.find(b => b.model.pickables.includes(obj));
    bays.forEach(b => b.model.highlight([]));
    if (!bay || !comp || comp === 'hull') { S.selected = null; info.mesh.visible = false; renderPanel(); return; }
    S.selected = { bay, comp }; S.focus = bays.indexOf(bay);
    bay.model.highlight([comp]);
    const v = fleetV(bay.vid), C = COMPONENT_BY_ID[comp], h = v?.health?.[comp];
    let foot = '', footColor;
    if (S.drill && !S.drill.done) {
      const d = S.drill;
      if (bay.vid !== d.vehicle) { foot = 'Wrong vehicle — check the job card.'; footColor = '#E8571B'; d.wrong++; }
      else if (comp === FAULT_BY_ID[d.fault].comp) { finishDrill(true); foot = `FOUND IT — ${FAULT_BY_ID[d.fault].name}. Score ${d.points}.`; footColor = '#7FB069'; }
      else { foot = 'Not this assembly. Think about the complaint.'; footColor = '#E8571B'; d.wrong++; }
    } else if (v && S.heat) {
      const f = FAULTS.find(x => x.comp === comp && v.probs?.[x.id] > 0.2);
      if (f) { foot = `AI: ${f.name} ${Math.round(v.probs[f.id] * 100)}% → ${f.proc}`; footColor = '#E8571B'; }
    }
    drawInfo(info, { kicker: `${COMP_NUM[comp]} · ${C.code} · ${fleetV(bay.vid)?.name || ''}`, title: C.name, body: C.desc, health: S.scenario === 'drill' ? null : h, foot, footColor });
    const p = new THREE.Vector3(); (hit.point ? p.copy(hit.point) : p.set(bay.x, 2, 0));
    const camP = renderer.xr.isPresenting ? renderer.xr.getCamera().getWorldPosition(new THREE.Vector3()) : camera.position;
    const dir = camP.clone().sub(p).setY(0).normalize();
    info.mesh.position.copy(p).add(dir.multiplyScalar(0.9)).setY(Math.max(1.4, Math.min(2.4, p.y + 0.6)));
    if (S.mode === 'cardboard') {
      const look = p.clone().sub(camP).setY(0).normalize(), side = new THREE.Vector3().crossVectors(look, camera.up).normalize();
      info.mesh.position.copy(camP).addScaledVector(look, 1.8).addScaledVector(side, 0.75).setY(EYE - 0.1);
    }
    info.mesh.scale.setScalar(S.mode === 'cardboard' ? 0.62 : 1);
    info.mesh.lookAt(camP.x, info.mesh.position.y, camP.z);
    info.mesh.visible = true;
    renderPanel(foot);
    if (S.mode !== 'xr') speak(C.name);
  }

  function renderPanel(foot) {
    const box = $('[data-panel]', page);
    const d = S.drill;
    if (!S.selected && !d) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    let html = '';
    if (d) html += `<div class="xr-card" style="margin-bottom:8px;max-width:none"><span class="mono" style="font-size:11px;color:var(--signal)">JOB CARD · ${d.done ? (d.ok ? 'COMPLETE' : 'ENDED') : 'OPEN'} · ${Math.round(((d.end || performance.now()) - d.t0) / 1000)} s</span><h4>${esc(fleetV(d.vehicle)?.name || d.vehicle)}</h4><p>“${esc(d.complaint)}”</p><p class="mono" style="font-size:11px;margin-top:6px">Wrong selections: ${d.wrong}</p></div>`;
    if (S.selected) { const C = COMPONENT_BY_ID[S.selected.comp]; html += `<div class="xr-card" style="max-width:none"><span class="mono" style="font-size:11px;color:var(--signal)">${COMP_NUM[S.selected.comp]} · ${C.code}</span><h4>${esc(C.name)}</h4><p>${esc(C.desc)}</p>${foot ? `<p style="margin-top:6px;color:#EFE8D2"><b>${esc(foot)}</b></p>` : ''}</div>`; }
    box.innerHTML = html;
  }

  // ---------- drill ----------
  function startDrill() {
    const faults = DX_FAULTS; let r = Math.random() * faults.reduce((a, f) => a + PRIORS[f], 0), fault = faults[0];
    for (const f of faults) { r -= PRIORS[f]; if (r <= 0) { fault = f; break; } }
    const bay = bays[Math.floor(Math.random() * bays.length)];
    const present = SYMPTOMS.filter(s => oracle(s.id, fault)).sort((a, b) => (b.lik[fault] || 0) - (a.lik[fault] || 0)).slice(0, 2);
    const complaint = present.length ? present.map(s => s.label).join('; ') : 'Vehicle feels wrong under load';
    S.drill = { fault, vehicle: bay.vid, complaint, t0: performance.now(), wrong: 0, done: false, points: 0 };
    S.selected = null; info.mesh.visible = false;
    refreshBoards(); renderPanel(); jobCard();
    speak(`Job card. ${fleetV(bay.vid)?.name || ''}. Crew reports: ${complaint}. Find the faulty assembly.`);
  }
  async function finishDrill(ok) {
    const d = S.drill; if (!d || d.done) return;
    d.done = true; d.ok = ok; d.end = performance.now();
    const secs = (d.end - d.t0) / 1000;
    d.points = ok ? Math.max(100, Math.round(1000 - secs * 4 - d.wrong * 120)) : 0;
    jobCard();
    await recordAttempt({ kind: 'vr-drill', mode: 'drill', truth: d.fault, correct: ok, wrong: d.wrong, seconds: Math.round(secs), points: d.points, score: ok ? d.points / 1000 : 0 });
    toast({ title: ok ? 'Fault located' : 'Drill ended', body: `${esc(FAULT_BY_ID[d.fault].name)} · ${d.points} pts`, level: ok ? 'ok' : 'warning' });
    if (ok) speak(`Correct. ${FAULT_BY_ID[d.fault].name}. ${d.points} points.`);
    renderActs();
  }
  const job = canvasPanel(2.6, 1.5, 300);
  job.mesh.position.set(-3.2, 1.9, 8.6); job.mesh.rotation.y = 0.5; job.mesh.visible = false; scene.add(job.mesh);
  function jobCard() {
    const d = S.drill; job.mesh.visible = !!d; if (!d) return;
    const { c, g } = job, W = c.width;
    plate(g, W, c.height);
    g.fillStyle = '#E8571B'; g.fillRect(8, 8, W - 16, 70);
    g.fillStyle = '#fff'; F(g, 44, 'Big Shoulders Stencil Display', 800); g.fillText(d.done ? (d.ok ? 'JOB COMPLETE' : 'JOB ENDED') : 'JOB CARD · FAULT DRILL', 28, 58);
    g.fillStyle = '#1E2117'; F(g, 40, 'Barlow Condensed', 700); g.fillText(`VEHICLE: ${(fleetV(d.vehicle)?.name || d.vehicle).toUpperCase()}`, 28, 140);
    F(g, 30, 'Barlow', 500); g.fillStyle = '#3A3D2C';
    let y = wrap(g, `Crew report: “${d.complaint}.”`, 28, 196, W - 56, 40);
    F(g, 28, 'Barlow', 500); g.fillStyle = '#5E604A';
    wrap(g, d.done ? `${FAULT_BY_ID[d.fault].name} → ${FAULT_BY_ID[d.fault].proc}. Score ${d.points}.` : 'Walk to the vehicle and select the assembly most likely at fault.', 28, y + 10, W - 56, 36);
    job.tex.needsUpdate = true;
  }

  // ---------- controls ----------
  const keys = new Set();
  let yaw = 0, pitch = -0.08, locked = false, cardboard = null, orient = null, touchMove = false;
  camera.rotation.order = 'YXZ';
  const center = new THREE.Vector2(0, 0), ray = new THREE.Raycaster();
  const centerHit = () => { ray.setFromCamera(center, camera); return ray.intersectObjects(allPickables(), false).find(h => h.object.visible && h.object.userData.pick !== false && h.object.userData.comp !== 'hull') || null; };
  const clampPos = p => { p.x = THREE.MathUtils.clamp(p.x, -21.5, 21.5); p.z = THREE.MathUtils.clamp(p.z, -7.5, 15.5); };

  const onKey = e => { if (S.mode !== 'desktop' && S.mode !== 'cardboard') return; const k = e.key.toLowerCase(); if (e.type === 'keydown') { keys.add(k); if (S.mode === 'cardboard' && (k === 'enter' || k === ' ')) { e.preventDefault(); hsActivate(); } if (k === 'e') toggle('explode'); if (k === 'x') toggle('xray'); if (k === 'h') toggle('heat'); } else keys.delete(k); };
  addEventListener('keydown', onKey); addEventListener('keyup', onKey);
  const onMouse = e => { if (!locked) return; yaw -= e.movementX * 0.0022; pitch = THREE.MathUtils.clamp(pitch - e.movementY * 0.0022, -1.4, 1.4); };
  document.addEventListener('mousemove', onMouse);
  const onLock = () => { locked = document.pointerLockElement === renderer.domElement; $('[data-help]', page).textContent = S.mode === 'desktop' ? (locked ? 'WASD move · Shift run · mouse look · click inspect · E explode · X x-ray · H heat · Esc release' : 'Click the view to look around (pointer lock) · or drag') : ''; };
  document.addEventListener('pointerlockchange', onLock);
  let drag = null;
  renderer.domElement.addEventListener('pointerdown', e => {
    if (S.mode === 'desktop') { if (!locked && !isPhone()) renderer.domElement.requestPointerLock?.(); drag = { x: e.clientX, y: e.clientY, moved: false }; }
    if (S.mode === 'cardboard' && hs.live) hs.down = performance.now();
  });
  renderer.domElement.addEventListener('pointermove', e => { if (drag && !locked) { const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true; yaw -= dx * 0.004; pitch = THREE.MathUtils.clamp(pitch - dy * 0.004, -1.4, 1.4); drag.x = e.clientX; drag.y = e.clientY; } });
  const onUp = e => {
    if (S.mode === 'desktop' && drag) {
      if (locked) select(centerHit());
      else if (!drag.moved) { const h = stage.pick(e); select(h && h.object.userData.comp !== 'hull' ? h : null); }
    }
    if (S.mode === 'cardboard' && hs.down) { if (performance.now() - hs.down < 350) hsActivate(); hs.down = 0; }
    drag = null; touchMove = false;
  };
  addEventListener('pointerup', onUp);

  function onOrient(e) { orient = e; }
  const zee = new THREE.Vector3(0, 0, 1), q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)), eul = new THREE.Euler(), q0 = new THREE.Quaternion();
  function orientQuat(out) {
    if (!orient || orient.alpha == null) return false;
    const a = THREE.MathUtils.degToRad(orient.alpha), b = THREE.MathUtils.degToRad(orient.beta), g = THREE.MathUtils.degToRad(orient.gamma);
    const o = THREE.MathUtils.degToRad(screen.orientation?.angle || window.orientation || 0);
    eul.set(b, a, -g, 'YXZ'); out.setFromEuler(eul); out.multiply(q1); out.multiply(q0.setFromAxisAngle(zee, -o));
    return true;
  }

  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), oq = new THREE.Quaternion(), yawOffset = { v: 0 };
  stage.onTick(dt => {
    bays.forEach(b => b.model.update(dt));
    if (S.mode === 'desktop' || S.mode === 'cardboard') {
      if (S.mode === 'cardboard' && orientQuat(oq)) { camera.quaternion.copy(oq).premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yawOffset.v)); }
      else camera.rotation.set(pitch, yaw, 0);
      camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize(); right.crossVectors(fwd, camera.up).normalize();
      const sp = (keys.has('shift') ? 6 : 2.8) * dt;
      if (keys.has('w') || keys.has('arrowup') || touchMove) camera.position.addScaledVector(fwd, sp);
      if (keys.has('s') || keys.has('arrowdown')) camera.position.addScaledVector(fwd, -sp);
      if (keys.has('a') || keys.has('arrowleft')) camera.position.addScaledVector(right, -sp);
      if (keys.has('d') || keys.has('arrowright')) camera.position.addScaledVector(right, sp);
      if (S.mode === 'cardboard' && hs.pad) {
        if (Math.abs(hs.pad.y) > 0.35) camera.position.addScaledVector(fwd, -hs.pad.y * 2.8 * dt);
        if (Math.abs(hs.pad.x) > 0.35) camera.position.addScaledVector(right, hs.pad.x * 2.8 * dt);
      }
      camera.position.y = EYE; clampPos(camera.position);
      if (S.mode === 'cardboard') hsTick();
    }
    if (S.drill && !S.drill.done && S.mode !== 'xr') { const el2 = $('[data-panel] .mono', page); if (el2) el2.parentElement.querySelector('span').textContent = `JOB CARD · OPEN · ${Math.round((performance.now() - S.drill.t0) / 1000)} s`; }
  });
  const gaze = new THREE.Mesh(new THREE.RingGeometry(0.008, 0.012, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true }));
  gaze.position.set(0, 0, -0.6); gaze.renderOrder = 999; gaze.visible = false; camera.add(gaze); scene.add(camera);

  // ---------- phone headset ----------
  const HS_KEY = 'ratha.headset';
  const hs = { on: false, live: false, stereo: null, down: 0, target: null, dwell: 0, fired: null, gpPrev: false, centered: false, lock: null, pad: null,
    cfg: (() => { try { return JSON.parse(localStorage.getItem(HS_KEY)) || {}; } catch { return {}; } })() };
  // floor rings: look at one for a second to walk there
  const spots = [[0, 9.5], ...BAYS.flatMap(b => [[b.x, 4.6], [b.x - 3.4, 3.6], [b.x, -4.4]])].map(([x, z]) => {
    const d = new THREE.Mesh(new THREE.CircleGeometry(0.45, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xE8571B, transparent: true, opacity: 0.2, depthWrite: false }));
    d.add(new THREE.Mesh(new THREE.RingGeometry(0.34, 0.45, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xE8571B, transparent: true, opacity: 0.9, depthWrite: false })));
    d.position.set(x, 0.02, z); d.userData.spot = true; d.visible = false; world.add(d); return d;
  });
  // look-down menu
  const menu = { group: new THREE.Group(), buttons: [] };
  menu.group.visible = false; scene.add(menu.group);
  [
    ['Previous vehicle', () => walkTo((S.focus + 2) % 3)],
    ['Next vehicle', () => walkTo((S.focus + 1) % 3)],
    ['Recenter', () => recenter()],
    ['Explode', () => toggle('explode'), () => bays[S.focus].model.explodeTarget],
    ['X-ray', () => toggle('xray'), () => bays[S.focus].model.xray],
    [() => (S.scenario === 'drill' ? 'New job' : 'Heat map'), () => (S.scenario === 'drill' ? startDrill() : toggle('heat')), () => S.scenario !== 'drill' && S.heat],
    [() => (S.scenario === 'drill' ? 'Free mode' : 'Fault drill'), () => setScenario(S.scenario === 'drill' ? 'free' : 'drill')],
    ['Close info', () => select(null)],
    ['Exit VR', () => launch()],
  ].forEach(([label, run, isOn], i) => {
    const p = canvasPanel(0.34, 0.14, 800);
    p.mesh.position.set(((i % 3) - 1) * 0.37, (1 - Math.floor(i / 3)) * 0.17, 0);
    p.mesh.userData.btn = { label: typeof label === 'function' ? label : () => label, run, isOn, p };
    menu.group.add(p.mesh); menu.buttons.push(p.mesh);
  });
  function drawMenu() {
    menu.buttons.forEach(m => {
      const { label, isOn, p } = m.userData.btn, { c, g } = p, W = c.width, H = c.height, hot = hs.target?.obj === m;
      g.clearRect(0, 0, W, H);
      g.fillStyle = isOn?.() ? '#E8571B' : 'rgba(20,23,15,.94)'; g.fillRect(0, 0, W, H);
      g.strokeStyle = hot ? '#F2C14E' : 'rgba(230,222,198,.5)'; g.lineWidth = hot ? 12 : 4; g.strokeRect(6, 6, W - 12, H - 12);
      const text = label().toUpperCase(); let size = 48; F(g, size, 'Barlow Condensed', 700);
      while (g.measureText(text).width > W - 34 && size > 26) F(g, (size -= 2), 'Barlow Condensed', 700);
      g.fillStyle = '#EFE8D2'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(text, W / 2, H / 2 + 2); g.textAlign = 'left'; g.textBaseline = 'alphabetic';
      p.tex.needsUpdate = true;
    });
  }
  function setScenario(s) {
    S.scenario = s; root.querySelectorAll('[data-scn] button').forEach(b => b.classList.toggle('on', b.dataset.s === s));
    if (s === 'drill') startDrill(); else { S.drill = null; jobCard(); renderPanel(); refreshBoards(); }
    renderActs(); if (menu.group.visible) drawMenu();
  }
  function recenter(tx = bays[S.focus].x, tz = 0) {   // turn the world so the view faces the vehicle
    if (!orientQuat(oq)) return;
    const h0 = new THREE.Euler().setFromQuaternion(oq, 'YXZ').y;
    yawOffset.v = Math.atan2(-(tx - camera.position.x), -(tz - camera.position.z)) - h0;
  }
  function glide(p) {
    const from = camera.position.clone(), to = new THREE.Vector3(p.x, EYE, p.z), t0 = performance.now(); clampPos(to);
    menu.group.visible = false;
    let best = 0; bays.forEach((b, i) => { if (Math.abs(b.x - p.x) < Math.abs(bays[best].x - p.x)) best = i; }); S.focus = best;
    const off = stage.onTick(() => { const k = Math.min(1, (performance.now() - t0) / 650), e = k * k * (3 - 2 * k); camera.position.lerpVectors(from, to, e); if (k >= 1) off(); });
  }
  const blockers = () => [info.mesh, job.mesh, ...bays.map(b => b.board.mesh)];
  function gazeTarget() {
    ray.setFromCamera(center, camera);
    if (menu.group.visible) { const m = ray.intersectObjects(menu.buttons, false)[0]; if (m) { hs.dist = m.distance; return { kind: 'menu', obj: m.object, need: 0.8 }; } }
    const h = ray.intersectObjects([...blockers(), ...allPickables(), ...spots, floor], false)
      .find(x => x.object.visible && x.object.userData.pick !== false && x.object.userData.comp !== 'hull');
    hs.dist = h ? h.distance : 12;
    if (!h) return null;
    if (blockers().includes(h.object)) return { kind: 'panel', obj: h.object, need: Infinity };   // reading a panel never selects what is behind it
    if (h.object.userData.spot) return { kind: 'spot', obj: h.object, need: 1.0 };
    if (h.object.userData.floor) return { kind: 'floor', obj: h.object, point: h.point, need: Infinity };
    return { kind: 'part', obj: h.object, hit: h, need: 1.3 };
  }
  function hsActivate(t = hs.target) {
    if (!hs.live || !t) return;
    hs.fired = t.obj; hs.dwell = 0; navigator.vibrate?.(18);
    if (t.kind === 'menu') { t.obj.userData.btn.run(); drawMenu(); }
    else if (t.kind === 'spot') glide(t.obj.position);
    else if (t.kind === 'floor') glide(t.point);
    else if (t.kind === 'part') select(t.hit);
    else if (t.kind === 'panel' && t.obj === info.mesh) select(null);
  }
  const look = new THREE.Vector3();
  function hsTick() {
    const now = performance.now(), dt = Math.min(0.25, (now - (hs.last || now)) / 1000); hs.last = now;   // real time: slow phones still dwell 1 s
    if (!hs.centered && orientQuat(oq)) { recenter(); hs.centered = true; }
    if (!hs.live) return;
    if (hs.down && performance.now() - hs.down > 350) touchMove = true;   // hold the headset button to walk forward
    const gp = [...(navigator.getGamepads?.() || [])].find(g => g && g.connected);
    hs.pad = gp ? { x: gp.axes[0] || 0, y: gp.axes[1] || 0 } : null;
    const pressed = !!gp && gp.buttons.slice(0, 4).some(b => b.pressed);
    if (pressed && !hs.gpPrev) hsActivate(); hs.gpPrev = pressed;
    camera.getWorldDirection(look);
    const pitchNow = Math.asin(THREE.MathUtils.clamp(look.y, -1, 1));
    if (!menu.group.visible && pitchNow < -0.62) {
      const flat = look.clone().setY(0); if (flat.lengthSq() < 1e-4) flat.set(0, 0, -1); flat.normalize();
      menu.group.position.copy(camera.position).addScaledVector(flat, 0.95).setY(EYE - 0.85);
      menu.group.lookAt(camera.position); menu.group.visible = true; drawMenu();
    } else if (menu.group.visible && (pitchNow > -0.2 || menu.group.position.distanceTo(camera.position) > 1.8)) menu.group.visible = false;
    const t = gazeTarget(), was = hs.target;
    if (t?.obj !== was?.obj) { hs.dwell = 0; if (t?.kind === 'menu' || was?.kind === 'menu') { hs.target = t; drawMenu(); } }
    hs.target = t;
    if (hs.fired && t?.obj !== hs.fired) hs.fired = null;
    const armed = t && t.need < Infinity && t.obj !== hs.fired;
    if (armed) { hs.dwell += dt; if (hs.dwell >= t.need) hsActivate(t); }
    const k = armed ? Math.min(1, hs.dwell / t.need) : 0;
    // the dot sits at the depth of what you look at: any nearer and each eye would see its own dot
    const d = THREE.MathUtils.clamp(hs.dist * 0.98, 0.6, 20);
    gaze.position.z = -d; gaze.scale.setScalar((1 + k * 1.6) * d / 0.6); gaze.material.color.set(k > 0 ? 0xE8571B : t ? 0xEFE8D2 : 0x8a8970);
    spots.forEach(sp => { const hot = t?.obj === sp; sp.material.opacity = hot ? 0.5 : 0.2; sp.scale.setScalar(hot ? 1.1 + 0.08 * Math.sin(performance.now() / 110) : 1); });
  }
  const onFs = () => { if (hs.on && !document.fullscreenElement && hs.wasFull) launch(); };
  document.addEventListener('fullscreenchange', onFs);
  async function hsStart() {
    if (typeof DeviceOrientationEvent.requestPermission === 'function') await DeviceOrientationEvent.requestPermission().catch(() => {});
    addEventListener('deviceorientation', onOrient);
    hs.wasFull = false;
    try { await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); hs.wasFull = !!document.fullscreenElement; await screen.orientation?.lock?.('landscape'); } catch { /* not every browser allows it */ }
    try { hs.lock = await navigator.wakeLock?.request('screen'); } catch { /* optional */ }
    renderer.setPixelRatio(Math.min(1.5, devicePixelRatio)); stage.resize();
    hs.stereo = createHeadsetRenderer(renderer); Object.assign(hs.stereo.cfg, hs.cfg);
    cardboard = hs.stereo; stage.setRender((sc, cam) => hs.stereo.render(sc, cam));
    root.classList.add('hs-mode');
    hs.on = true; hs.live = false; hs.centered = false; gaze.visible = true; spots.forEach(sp => (sp.visible = true));
    hsSetup();
  }
  function hsSetup() {
    const box = $('[data-center]', page), W = () => renderer.domElement.clientWidth;
    box.innerHTML = `<div class="hs-setup">
      <i class="hs-cross" data-l></i><i class="hs-cross" data-r></i>
      <div class="hs-turn">${icon('rotate-cw')}<b>Turn the phone sideways</b><span>The headset needs landscape.</span></div>
      <div class="hs-card">
        <p><b>Fit check:</b> put the phone in the headset and look. If you see <b>two</b> crosses, take it out and move <b>Lens spacing</b> until they become one. Then press <b>Start</b> and put the phone in within 5 seconds.</p>
        <p class="mono">IN THE HEADSET · look at a part 1 s = inspect · look at an orange ring = walk there · look down = menu · headset button / remote = do it now · hold button = walk</p>
        <div class="hs-row"><label>Lens spacing<input type="range" data-sep step="1"></label><label>Zoom<input type="range" data-fov min="60" max="100" step="1"></label>
          <button class="btn sm" data-hsx>Cancel</button><button class="btn sm primary" data-hsgo>Start</button></div>
      </div>
      <div class="hs-count hidden" data-count></div>
    </div>`;
    const sep = $('[data-sep]', box), fov = $('[data-fov]', box), cfg = hs.stereo.cfg;
    const place = () => { const w = W(), s = hs.stereo.layout().sep; $('[data-l]', box).style.left = `${w / 2 - s / 2}px`; $('[data-r]', box).style.left = `${w / 2 + s / 2}px`; };
    const sync = () => { const w = W(); sep.min = Math.round(w * 0.3); sep.max = Math.round(w * 0.62); sep.value = cfg.sep ?? defaultSep(w); fov.value = cfg.fov; place(); };
    const save = () => { hs.cfg = { sep: cfg.sep, fov: cfg.fov }; localStorage.setItem(HS_KEY, JSON.stringify(hs.cfg)); place(); };
    sep.oninput = () => { cfg.sep = +sep.value; save(); };
    fov.oninput = () => { cfg.fov = +fov.value; save(); };
    addEventListener('resize', sync); hs.unsync = () => removeEventListener('resize', sync);
    sync();
    $('[data-hsx]', box).onclick = () => launch();
    $('[data-hsgo]', box).onclick = () => {
      $('.hs-card', box).classList.add('hidden');
      let n = 5; const cnt = $('[data-count]', box); cnt.classList.remove('hidden'); cnt.textContent = n;
      speak('Put the phone in the headset.');
      hs.countT = setInterval(() => {
        n -= 1; cnt.textContent = n;
        if (n > 0) return;
        clearInterval(hs.countT); hs.unsync?.(); box.innerHTML = '';
        hs.live = true; root.classList.add('hs-on'); if (asked) walkTo(S.focus); else recenter();
        speak('You are in the maintenance bay. Look down for the menu. Look at an orange ring to walk.');
      }, 1000);
    };
  }
  function hsStop() {
    if (!hs.on) return;
    clearInterval(hs.countT); hs.unsync?.();
    hs.on = hs.live = false; hs.down = 0; root.classList.remove('hs-on', 'hs-mode'); menu.group.visible = false; spots.forEach(sp => (sp.visible = false));
    hs.lock?.release?.().catch(() => {}); hs.lock = null;
    try { screen.orientation?.unlock?.(); } catch { /* ignore */ }
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    removeEventListener('deviceorientation', onOrient);
    renderer.setPixelRatio(Math.min(2, devicePixelRatio)); stage.setRender(null); cardboard = null;
    info.mesh.scale.setScalar(1); gaze.position.z = -0.6; gaze.scale.setScalar(1); gaze.visible = false;
  }

  // ---------- WebXR VR ----------
  let xrSession = null, baseRef = null;
  async function startXR() {
    xrSession = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'] });
    renderer.xr.setReferenceSpaceType('local-floor');
    await renderer.xr.setSession(xrSession);
    baseRef = renderer.xr.getReferenceSpace();
    teleport(new THREE.Vector3(0, 0, 9));
    const marker = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.28, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xE8571B }));
    marker.visible = false; scene.add(marker);
    const ctrls = [0, 1].map(i => {
      const c = renderer.xr.getController(i);
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]), new THREE.LineBasicMaterial({ color: 0xE8571B }));
      line.scale.z = 8; c.add(line); scene.add(c);
      const grip = renderer.xr.getControllerGrip(i);
      grip.add(new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.03, 0.12), new THREE.MeshStandardMaterial({ color: 0x2B3319 }))); scene.add(grip);
      c.addEventListener('selectstart', () => (c.userData.sel = true));
      c.addEventListener('selectend', () => {
        c.userData.sel = false;
        const h = rayFrom(c);
        if (h?.object.userData.floor) teleport(h.point);
        else select(h && h.object.userData.comp !== 'hull' ? h : null);
      });
      c.addEventListener('squeezeend', () => toggle('explode'));
      return { c, line, grip };
    });
    const rot = new THREE.Matrix4(), rc = new THREE.Raycaster();
    function rayFrom(c) {
      rot.identity().extractRotation(c.matrixWorld);
      rc.ray.origin.setFromMatrixPosition(c.matrixWorld); rc.ray.direction.set(0, 0, -1).applyMatrix4(rot);
      return rc.intersectObjects([...allPickables(), floor], false).find(h => h.object.visible && h.object.userData.pick !== false) || null;
    }
    const offT = stage.onTick(() => {
      let showM = false;
      ctrls.forEach(({ c, line }) => { const h = rayFrom(c); line.scale.z = h ? h.distance : 8; if (h?.object.userData.floor && c.userData.sel) { marker.position.copy(h.point); showM = true; } });
      marker.visible = showM;
    });
    xrSession.addEventListener('end', () => { offT(); ctrls.forEach(({ c, grip }) => { scene.remove(c); scene.remove(grip); }); scene.remove(marker); xrSession = null; if (S.mode === 'xr') launch(); });
  }
  function teleport(p) {
    if (!baseRef) return;
    const xrCam = renderer.xr.getCamera(), head = new THREE.Vector3().setFromMatrixPosition(xrCam.matrixWorld);
    // offset relative to the current offset reference space
    const off = { x: p.x - (head.x - (teleport.ox || 0)), z: p.z - (head.z - (teleport.oz || 0)) };
    clampPos(off); teleport.ox = off.x; teleport.oz = off.z;
    renderer.xr.setReferenceSpace(baseRef.getOffsetReferenceSpace(new XRRigidTransform({ x: -off.x, y: 0, z: -off.z, w: 1 })));
  }

  // ---------- modes ----------
  function toggle(k) {
    if (k === 'explode') { const b = bays[S.focus]; b.model.setExplode(!b.model.explodeTarget); }
    if (k === 'xray') { const b = bays[S.focus]; b.model.setXray(!b.model.xray); }
    if (k === 'heat') { S.heat = !S.heat; refreshBoards(); }
    renderActs();
  }
  function renderActs() {
    const b = bays[S.focus];
    $('[data-acts]', page).innerHTML = !S.mode ? '' : `${bays.map((x, i) => `<button class="btn sm ${S.focus === i ? 'on' : ''}" data-go="${i}">${icon('navigation', 'sm')}${esc(fleetV(x.vid)?.name || x.type)}</button>`).join('')}
      <button class="btn sm ${b.model.explodeTarget ? 'on' : ''}" data-tog="explode">${icon('expand', 'sm')}Explode</button><button class="btn sm ${b.model.xray ? 'on' : ''}" data-tog="xray">${icon('scan-eye', 'sm')}X-ray</button>${S.scenario !== 'drill' ? `<button class="btn sm ${S.heat ? 'on' : ''}" data-tog="heat">${icon('flame', 'sm')}Heat</button>` : `<button class="btn sm accent" data-drill>${icon('rotate-ccw', 'sm')}${S.drill?.done ? 'New job' : 'Restart'}</button>`}
      ${S.mode === 'cardboard' ? `<button class="btn sm" data-recenter>${icon('locate-fixed', 'sm')}Recenter</button>` : ''}<button class="btn sm" data-exit>${icon('log-out', 'sm')}Exit</button>`;
  }
  function walkTo(i) {
    S.focus = i; const b = bays[i];
    const p = S.mode === 'cardboard' ? new THREE.Vector3(b.x + 1.6, EYE, 5.4) : new THREE.Vector3(b.x + 4.2, EYE, 9.8);
    const from = camera.position.clone(), t0 = performance.now();
    const yaw0 = yaw, yaw1 = Math.atan2(-(b.x - p.x), -(0 - p.z));
    const o0 = yawOffset.v; let o1 = o0;
    if (S.mode === 'cardboard' && orientQuat(oq)) { const want = yaw1 - new THREE.Euler().setFromQuaternion(oq, 'YXZ').y; o1 = o0 + ((((want - o0) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI); }
    if (hs.on) menu.group.visible = false;
    const off = stage.onTick(() => { const k = Math.min(1, (performance.now() - t0) / 900), e = k * k * (3 - 2 * k); camera.position.lerpVectors(from, p, e); if (S.mode === 'cardboard') yawOffset.v = o0 + (o1 - o0) * e; if (S.mode === 'desktop') { yaw = yaw0 + (((yaw1 - yaw0 + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * e; pitch = -0.12; } if (k >= 1) off(); });
    renderActs();
  }
  root.addEventListener('click', e => {
    const t = e.target;
    if (t.closest('[data-back]')) return S.mode ? launch() : go('');
    const g = t.closest('[data-go]'); if (g) walkTo(+g.dataset.go);
    const tg = t.closest('[data-tog]'); if (tg) toggle(tg.dataset.tog);
    if (t.closest('[data-drill]')) startDrill();
    if (t.closest('[data-exit]')) launch();
    if (t.closest('[data-recenter]')) recenter();
    const sc = t.closest('[data-scn] button');
    if (sc) setScenario(sc.dataset.s);
  });

  async function launch() {
    if (xrSession) { await xrSession.end().catch(() => {}); }
    if (document.pointerLockElement) document.exitPointerLock();
    hsStop();
    S.mode = null; gaze.visible = false;
    $('[data-cross]', page).classList.add('hidden'); $('[data-modetag]', page).classList.add('hidden'); $('[data-help]', page).textContent = '';
    renderActs();
    let vrOK = false; try { vrOK = !!(navigator.xr && await navigator.xr.isSessionSupported('immersive-vr')); } catch { /* none */ }
    const gyro = 'DeviceOrientationEvent' in window && isPhone();
    $('[data-center]', page).innerHTML = `<div class="xr-launch">
      <div class="hero-kicker">XR-2 · Virtual reality</div><div class="vname" style="font-size:30px;color:#EFE8D2">Enter the maintenance bay</div>
      <p style="color:#A6A488;margin:0;font-size:14px">Three fleet vehicles at 1:1 scale with live AI status boards. Choose <b style="color:#EFE8D2">Fault drill</b> (top right) for a timed, AI-free inspection exercise.</p>
      <button class="xr-mode ${vrOK ? '' : 'disabled'}" data-m="xr">${icon('glasses')}<div><h4>VR headset</h4><p>${vrOK ? 'WebXR immersive VR — controller rays to inspect, point at the floor to teleport, grip to explode.' : 'No WebXR VR device detected (Quest browser / PC VR).'}</p></div>${icon('chevron-right')}</button>
      <button class="xr-mode ${gyro ? '' : 'disabled'}" data-m="cardboard">${icon('smartphone')}<div><h4>Phone headset</h4><p>${gyro ? 'Cardboard, VR Box or any viewer you slide the phone into. Look at a part to inspect it, at an orange ring to walk, look down for the menu.' : 'Open this page on the phone (QR, top bar), then put the phone in the headset.'}</p></div>${icon('chevron-right')}</button>
      <button class="xr-mode" data-m="desktop">${icon('mouse-pointer-2')}<div><h4>Desktop walk-through</h4><p>Mouse-look and WASD, click to inspect. Works everywhere.</p></div>${icon('chevron-right')}</button>
    </div>`;
    $('[data-center]', page).onclick = async e => {
      const b = e.target.closest('[data-m]'); if (!b || b.classList.contains('disabled')) return;
      $('[data-center]', page).innerHTML = '';
      S.mode = b.dataset.m;
      $('[data-modetag]', page).textContent = { xr: 'Headset', cardboard: 'Phone headset', desktop: 'Desktop' }[S.mode]; $('[data-modetag]', page).classList.remove('hidden');
      try {
        if (S.mode === 'xr') await startXR();
        if (S.mode === 'cardboard') await hsStart();
        if (S.mode === 'desktop') { $('[data-cross]', page).classList.remove('hidden'); onLock(); }
        renderActs();
      } catch (err) { toast({ title: 'Could not start', body: esc(err.message), level: 'warning' }); launch(); }
    };
  }

  const offF = on('fleet', refreshBoards);
  const offV = registerVoice([
    { phrases: ['explode'], label: 'explode', run: () => toggle('explode') },
    { phrases: ['x-ray', 'xray', 'x ray'], label: 'x-ray', run: () => toggle('xray') },
    { re: /^(go to|walk to) (.+)$/, label: 'go to <vehicle>', run: m => { const i = bays.findIndex(b => (fleetV(b.vid)?.name || '').toLowerCase().includes(m[2]) || VEHICLE_TYPES[b.type].name.toLowerCase().includes(m[2])); if (i >= 0) walkTo(i); } },
    { phrases: ['new job', 'start drill'], label: 'start drill', run: () => setScenario('drill') },
    { phrases: ['recenter', 're-center'], label: 'recenter', run: () => recenter() },
  ]);
  refreshBoards(); launch();
  return () => {
    offF(); offV(); xrSession?.end().catch(() => {});
    hsStop(); document.removeEventListener('fullscreenchange', onFs);
    removeEventListener('pointerup', onUp); removeEventListener('keydown', onKey); removeEventListener('keyup', onKey); removeEventListener('deviceorientation', onOrient);
    document.removeEventListener('mousemove', onMouse); document.removeEventListener('pointerlockchange', onLock);
    if (document.pointerLockElement) document.exitPointerLock();
    stage.dispose();
  };
}
