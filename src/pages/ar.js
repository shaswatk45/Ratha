// §07 AR Field Mode — the phone becomes the technician's AR maintenance aid.
//   1. WebXR immersive-ar  : hit-test placement of the vehicle twin (1:1 or tabletop), DOM-overlay HUD
//   2. Marker tracking     : ArUco markers + POSIT pose (works on any camera, incl. laptop webcams)
//   3. Inspection camera   : on-device colour-segmentation CV for corrosion / leak candidates → defect log
//   4. 3D preview          : no-camera fallback
// All modes follow "casts" from the laptop (vehicle, component, procedure step).
import * as THREE from 'three';
import { el, icon, esc, $, $$, healthColor, isPhone } from '../core/dom.js';
import { state, on } from '../core/state.js';
import { api } from '../core/net.js';
import { go } from '../core/router.js';
import { toast } from '../core/ui.js';
import { registerVoice, speak } from '../core/voice.js';
import { createStage } from '../three/stage.js';
import { createViewer } from '../three/viewer.js';
import { VehicleModel, PART_LABELS, COMP_NUM } from '../three/vehicle.js';
import { createTracker, applyPose, MARKERS } from '../xr/aruco.js';
import { createInspector, DEFECT_CLASSES, severity } from '../xr/inspect.js';
import { FLEET, VEHICLE_TYPES, COMPONENTS, COMPONENT_BY_ID, FAULTS, FAULT_BY_ID } from '../../shared/catalog.js';
import { PROC_BY_ID, ACT_VERB } from '../../shared/procedures.js';

export async function mount(page, { query }) {
  const v0 = FLEET.find(v => v.id === query.vehicle);
  const ctx = {
    vehicle: v0?.id || '', type: v0?.type || query.type || 'APC', hull: v0?.hull || '',
    comp: query.comp || null, proc: PROC_BY_ID[query.proc] ? query.proc : null, step: +query.step || 0,
    heat: true, explode: false, xray: false, follow: true,
  };
  let mode = null, cur = null;   // cur = { stop(), models(), rebuild(), buttons() }
  const health = () => (ctx.vehicle ? state.fleet?.vehicles.find(v => v.id === ctx.vehicle)?.health : null);

  page.innerHTML = `<div class="xr" data-root>
    <div class="xr-vp" data-vp></div>
    <div class="xr-top" data-top>
      <button class="btn icon sm" data-back title="Back">${icon('arrow-left', 'sm')}</button>
      <span class="ttl">AR Field Mode</span><span class="tag signal hidden" data-modetag></span>
      <span class="sp"></span>
      <select class="input" data-veh style="width:auto;height:32px;background:rgba(29,33,22,.85);color:#E6DEC6;border-color:rgba(230,222,198,.25)"><option value="">Training model</option>${FLEET.map(v => `<option value="${v.id}">${v.name}</option>`).join('')}</select>
      <button class="btn icon sm ${ctx.follow ? 'on' : ''}" data-follow title="Follow casts from the laptop">${icon('cast', 'sm')}</button>
    </div>
    <div class="xr-center ar-list" data-center></div>
    <div class="xr-bottom hidden" data-bottom>
      <div data-card></div>
      <div class="xr-chips" data-chips></div>
      <div class="row wrap" style="gap:6px" data-actions></div>
    </div>
  </div>`;
  const root = $('[data-root]', page), vp = $('[data-vp]', page);
  $('[data-veh]', page).value = ctx.vehicle;
  // Prevent taps on the HUD from also triggering an XR "select" on the scene.
  ['[data-top]', '[data-bottom]', '[data-center]'].forEach(s => $(s, page).addEventListener('beforexrselect', e => e.preventDefault()));

  // ---------------- model state ----------------
  function applyModel(m) {
    m.setHeat(ctx.heat ? health() || null : null);
    const step = ctx.proc ? PROC_BY_ID[ctx.proc].steps[ctx.step] : null;
    m.highlight(step ? [step.part] : ctx.comp ? [ctx.comp] : []);
    m.resetParts();
    if (ctx.proc) {
      const removed = {};
      PROC_BY_ID[ctx.proc].steps.slice(0, ctx.step + 1).forEach(s => {
        if (s.act === 'remove' && s.anim) { removed[s.part] = s.anim; m.movePart(s.part, s.anim.dir, s.anim.dist, true); }
        if (s.act === 'install' && removed[s.part]) m.movePart(s.part, removed[s.part].dir, removed[s.part].dist, false);
      });
    }
    m.setExplode(ctx.explode);
    if (m.xray !== ctx.xray) m.setXray(ctx.xray);
  }
  const refreshModels = () => cur?.models().forEach(applyModel);

  // ---------------- HUD ----------------
  function renderHud() {
    const h = health();
    const card = $('[data-card]', page);
    if (ctx.proc) {
      const p = PROC_BY_ID[ctx.proc], s = p.steps[ctx.step];
      card.innerHTML = `<div class="xr-card"><div class="row" style="justify-content:space-between"><span class="mono" style="font-size:11px;color:var(--signal)">${p.id} · STEP ${ctx.step + 1}/${p.steps.length} · ${ACT_VERB[s.act].toUpperCase()}</span><button class="btn icon sm" data-x="proc">${icon('x', 'sm')}</button></div>
        <h4>${esc(PART_LABELS[s.part] || s.part)}</h4><p>${esc(s.t)}</p>
        ${s.warn ? `<div class="callout warning"><div class="ct">${icon('octagon-alert', 'sm')}Warning</div><p>${esc(s.warn)}</p></div>` : ''}${s.caution ? `<div class="callout caution"><div class="ct">${icon('triangle-alert', 'sm')}Caution</div><p>${esc(s.caution)}</p></div>` : ''}
        ${s.spec || s.tool ? `<p class="mono" style="font-size:12px;margin-top:6px">${s.tool ? '⚒ ' + esc(s.tool) : ''}${s.spec ? ' · SPEC ' + esc(s.spec) : ''}</p>` : ''}
        <div class="row" style="margin-top:8px;gap:6px"><button class="btn sm" data-step="-1" ${ctx.step ? '' : 'disabled'}>${icon('chevron-left', 'sm')}Back</button><button class="btn sm" data-say>${icon('volume-2', 'sm')}</button><span class="sp"></span><button class="btn sm accent" data-step="1" ${ctx.step < p.steps.length - 1 ? '' : 'disabled'}>Next${icon('chevron-right', 'sm')}</button></div></div>`;
    } else if (ctx.comp) {
      const c = COMPONENT_BY_ID[ctx.comp], hv = h?.[ctx.comp];
      const f = FAULTS.find(x => x.comp === ctx.comp);
      card.innerHTML = `<div class="xr-card"><div class="row" style="justify-content:space-between"><span class="mono" style="font-size:11px;color:var(--signal)">${COMP_NUM[ctx.comp]} · ${c.code}${hv != null ? ` · HEALTH ${Math.round(hv * 100)}%` : ''}</span><button class="btn icon sm" data-x="comp">${icon('x', 'sm')}</button></div>
        <h4>${esc(c.name)}</h4><p>${esc(c.desc)}</p>${f ? `<div class="row" style="margin-top:8px;gap:6px"><button class="btn sm accent" data-proc="${f.proc}">${icon('list-checks', 'sm')}${f.proc}</button><span class="mono" style="font-size:11px;color:#A6A488">${esc(f.name)}</span></div>` : ''}</div>`;
    } else card.innerHTML = '';
    $('[data-chips]', page).innerHTML = COMPONENTS.map(c => { const hv = h?.[c.id]; return `<span class="chip ${ctx.comp === c.id ? 'yes' : ''}" data-c="${c.id}"><span class="dot" style="background:${hv != null ? healthColor(hv) : '#8A9363'}"></span>${COMP_NUM[c.id]} ${esc(c.name.split(' ')[0])}</span>`; }).join('');
    const common = [['heat', 'flame', 'Heat', ctx.heat], ['explode', 'expand', 'Explode', ctx.explode], ['xray', 'scan-eye', 'X-ray', ctx.xray]];
    $('[data-actions]', page).innerHTML = (cur?.buttons?.() || '') + (mode === 'inspect' ? '' : common.map(([k, ic, l, onn]) => `<button class="btn sm ${onn ? 'on' : ''}" data-tog="${k}">${icon(ic, 'sm')}${l}</button>`).join(''));
  }

  function stepTo(i) {
    const p = PROC_BY_ID[ctx.proc]; if (!p) return;
    ctx.step = Math.max(0, Math.min(p.steps.length - 1, i));
    refreshModels(); renderHud(); cur?.focus?.();
    const s = p.steps[ctx.step];
    speak(`Step ${ctx.step + 1}. ${s.t} ${s.warn ? 'Warning. ' + s.warn : ''}`);
  }

  root.addEventListener('click', e => {
    const t = e.target;
    if (t.closest('[data-back]')) { if (mode) return launch(); return go(''); }
    if (t.closest('[data-follow]')) { ctx.follow = !ctx.follow; t.closest('[data-follow]').classList.toggle('on', ctx.follow); }
    const c = t.closest('[data-c]'); if (c) { ctx.comp = ctx.comp === c.dataset.c ? null : c.dataset.c; if (ctx.proc && ctx.comp) ctx.proc = null; refreshModels(); renderHud(); cur?.focus?.(); }
    const tg = t.closest('[data-tog]'); if (tg) { ctx[tg.dataset.tog] = !ctx[tg.dataset.tog]; refreshModels(); renderHud(); }
    const st = t.closest('[data-step]'); if (st) stepTo(ctx.step + +st.dataset.step);
    if (t.closest('[data-say]')) stepTo(ctx.step);
    const x = t.closest('[data-x]'); if (x) { if (x.dataset.x === 'proc') ctx.proc = null; else ctx.comp = null; refreshModels(); renderHud(); }
    const pr = t.closest('[data-proc]'); if (pr) { ctx.proc = pr.dataset.proc; ctx.step = 0; stepTo(0); }
  });
  $('[data-veh]', page).onchange = e => setVehicle(e.target.value);
  function setVehicle(id) {
    const v = FLEET.find(x => x.id === id);
    ctx.vehicle = v?.id || ''; ctx.hull = v?.hull || '';
    $('[data-veh]', page).value = ctx.vehicle;
    if (v && v.type !== ctx.type) { ctx.type = v.type; cur?.rebuild?.(); }
    refreshModels(); renderHud();
  }

  // ---------------- launch screen ----------------
  async function launch() {
    cur?.stop(); cur = null; mode = null;
    root.classList.remove('in-session');
    $('[data-modetag]', page).classList.add('hidden');
    $('[data-bottom]', page).classList.add('hidden');
    let xrOK = false;
    try { xrOK = !!(navigator.xr && await navigator.xr.isSessionSupported('immersive-ar')); } catch { /* unsupported */ }
    const camOK = !!navigator.mediaDevices?.getUserMedia;
    const secure = window.isSecureContext;
    $('[data-center]', page).innerHTML = `<div class="xr-launch">
      <div class="hero-kicker">XR-1 · Augmented reality</div>
      <div class="vname" style="font-size:30px;color:#EFE8D2">Choose an AR mode</div>
      ${ctx.proc ? `<div class="xr-card"><span class="mono" style="font-size:11px;color:var(--signal)">LOADED TASK</span><h4>${esc(PROC_BY_ID[ctx.proc].title)}</h4><p>Step-by-step guidance will be anchored on the vehicle.</p></div>` : ''}
      <button class="xr-mode ${xrOK ? '' : 'disabled'}" data-mode="webxr">${icon('box')}<div><h4>WebXR — place on the floor</h4><p>${xrOK ? 'One picture, phone in your hand. Walk around the twin at 1:1 or table scale.' : secure ? 'Needs Chrome on an ARCore Android phone.' : 'Needs HTTPS — open via the phone QR link.'}</p></div>${icon('chevron-right')}</button>
      <button class="xr-mode ${isPhone() && !secure ? 'disabled' : ''}" data-mode="headset">${icon('glasses')}<div><h4>In the headset</h4><p>${isPhone() ? 'Two pictures, one for each eye, for a phone headset with an open front. The vehicle stands on your floor.' : 'Made for a phone in a headset with an open front. Shows the QR code.'}</p></div>${icon('chevron-right')}</button>
      <button class="xr-mode ${camOK && secure ? '' : 'disabled'}" data-mode="marker">${icon('qr-code')}<div><h4>Marker tracking</h4><p>Print the ArUco sheet; each marker anchors a vehicle or the powerpack. Works with any camera.</p></div>${icon('chevron-right')}</button>
      <button class="xr-mode ${camOK && secure ? '' : 'disabled'}" data-mode="inspect">${icon('scan-search')}<div><h4>Inspection camera</h4><p>On-device vision flags corrosion and fluid-leak candidates; capture to the defect log.</p></div>${icon('chevron-right')}</button>
      <button class="xr-mode" data-mode="preview">${icon('rotate-3d')}<div><h4>3D preview</h4><p>No camera needed — inspect the twin with touch.</p></div>${icon('chevron-right')}</button>
      <div class="row wrap" style="gap:8px;justify-content:center"><a class="btn sm" href="#/markers">${icon('printer', 'sm')}Print markers</a>${!isPhone() ? `<button class="btn sm" data-qr>${icon('smartphone', 'sm')}Open on phone</button>` : ''}</div>
    </div>`;
    $('[data-center]', page).onclick = e => {
      const b = e.target.closest('[data-mode]'); if (b && !b.classList.contains('disabled')) { if (b.dataset.mode === 'headset') { if (isPhone()) go(`arvr?vehicle=${ctx.vehicle}`); else location.href = '/ar'; return; } start(b.dataset.mode); }
      if (e.target.closest('[data-qr]')) document.querySelector('[data-cmd=phone]')?.click();
    };
  }

  async function start(m) {
    $('[data-center]', page).innerHTML = '';
    $('[data-center]', page).onclick = null;
    mode = m;
    $('[data-modetag]', page).textContent = { webxr: 'WebXR', marker: 'Marker', inspect: 'Inspect', preview: '3D' }[m];
    $('[data-modetag]', page).classList.remove('hidden');
    $('[data-bottom]', page).classList.remove('hidden');
    try {
      cur = await ({ webxr: startWebXR, marker: startMarker, inspect: startInspect, preview: startPreview }[m])();
      refreshModels(); renderHud();
    } catch (err) {
      console.error(err);
      toast({ title: 'Could not start AR mode', body: esc(err.message || String(err)), level: 'warning' });
      launch();
    }
  }

  // ---------------- 1. WebXR immersive-ar ----------------
  async function startWebXR() {
    const stage = createStage(vp, { ar: true, xr: true, floor: false, orbit: false });
    stage.scene.fog = null;
    let model = new VehicleModel(ctx.type, { hullNo: ctx.hull });
    model.root.visible = false; stage.scene.add(model.root);
    let scale = 1 / 12, placed = false;
    const reticle = new THREE.Mesh(new THREE.RingGeometry(0.07, 0.095, 36).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xE8571B }));
    reticle.matrixAutoUpdate = false; reticle.visible = false; stage.scene.add(reticle);
    stage.shadowPlane.visible = false;

    const session = await navigator.xr.requestSession('immersive-ar', { requiredFeatures: ['hit-test'], optionalFeatures: ['dom-overlay', 'light-estimation'], domOverlay: { root } });
    root.classList.add('in-session');
    stage.renderer.xr.setReferenceSpaceType('local');
    await stage.renderer.xr.setSession(session);
    const viewerSpace = await session.requestReferenceSpace('viewer');
    const hitSource = await session.requestHitTestSource({ space: viewerSpace });
    const controller = stage.renderer.xr.getController(0);
    stage.scene.add(controller);
    const ray = new THREE.Raycaster(), rot = new THREE.Matrix4();
    toast({ title: 'Move the phone slowly', body: 'Scan the floor until the orange ring appears, then tap to place.', level: 'signal', timeout: 5000 });

    function place() {
      const p = new THREE.Vector3().setFromMatrixPosition(reticle.matrix);
      const cam = stage.renderer.xr.getCamera().position;
      model.root.position.copy(p);
      model.root.rotation.set(0, Math.atan2(cam.x - p.x, cam.z - p.z) + 0.45, 0);
      model.root.scale.setScalar(scale);
      model.root.visible = true; placed = true;
      stage.shadowPlane.visible = true; stage.shadowPlane.position.copy(p).add(new THREE.Vector3(0, 0.002, 0)); stage.shadowPlane.scale.setScalar(scale * 1.2);
      stage.sun.position.copy(p).add(new THREE.Vector3(2, 6, 3).multiplyScalar(Math.max(scale, 0.3))); stage.sun.target.position.copy(p); stage.sun.target.updateMatrixWorld();
      renderHud();
    }
    controller.addEventListener('select', () => {
      if (!placed) { if (reticle.visible) place(); return; }
      rot.identity().extractRotation(controller.matrixWorld);
      ray.ray.origin.setFromMatrixPosition(controller.matrixWorld);
      ray.ray.direction.set(0, 0, -1).applyMatrix4(rot);
      const hit = ray.intersectObjects(model.pickables, false).find(h => h.object.visible && h.object.userData.pick !== false && h.object.userData.comp !== 'hull');
      if (hit) { ctx.comp = hit.object.userData.comp; if (ctx.proc) ctx.proc = null; refreshModels(); renderHud(); speak(COMPONENT_BY_ID[ctx.comp].name); }
    });
    const offTick = stage.onTick((dt, t, frame) => {
      model.update(dt);
      if (!frame || placed) { reticle.visible = false; return; }
      const hits = frame.getHitTestResults(hitSource);
      if (hits.length) { reticle.visible = true; reticle.matrix.fromArray(hits[0].getPose(stage.renderer.xr.getReferenceSpace()).transform.matrix); }
      else reticle.visible = false;
    });
    let ended = false;
    session.addEventListener('end', () => { if (ended) return; ended = true; hitSource.cancel?.(); offTick(); stage.dispose(); root.classList.remove('in-session'); if (mode === 'webxr') { cur = null; launch(); } });
    return {
      models: () => [model],
      rebuild() { stage.scene.remove(model.root); const vis = model.root.visible, tr = { p: model.root.position.clone(), r: model.root.rotation.clone(), s: model.root.scale.clone() }; model = new VehicleModel(ctx.type, { hullNo: ctx.hull }); model.root.position.copy(tr.p); model.root.rotation.copy(tr.r); model.root.scale.copy(tr.s); model.root.visible = vis; stage.scene.add(model.root); },
      buttons: () => `<button class="btn sm" data-xr="scale">${icon('ruler', 'sm')}${scale === 1 ? '1:1' : '1:12'}</button><button class="btn sm" data-xr="replace">${icon('move', 'sm')}Re-place</button><button class="btn sm" data-xr="exit">${icon('log-out', 'sm')}Exit</button>`,
      action(a) {
        if (a === 'scale') { scale = scale === 1 ? 1 / 12 : 1; if (placed) { model.root.scale.setScalar(scale); stage.shadowPlane.scale.setScalar(scale * 1.2); } renderHud(); }
        if (a === 'replace') { placed = false; model.root.visible = false; stage.shadowPlane.visible = false; }
        if (a === 'exit') session.end();
      },
      stop() { if (!ended) session.end().catch(() => {}); },
    };
  }

  // ---------------- 2. ArUco marker tracking ----------------
  async function startMarker() {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    const box = vp.appendChild(el('<div style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%)"><video playsinline muted autoplay style="position:absolute;inset:0;width:100%;height:100%;object-fit:fill"></video><canvas class="overlay"></canvas></div>'));
    const video = box.querySelector('video'), ov = box.querySelector('canvas'), octx = ov.getContext('2d');
    video.srcObject = stream; await video.play();
    const fit = () => { const ar = video.videoWidth / video.videoHeight || 16 / 9; const W = vp.clientWidth, H = vp.clientHeight; let w = W, h = W / ar; if (h > H) { h = H; w = H * ar; } box.style.width = w + 'px'; box.style.height = h + 'px'; ov.width = w; ov.height = h; };
    fit(); const ro = new ResizeObserver(fit); ro.observe(vp);
    const stage = createStage(box, { ar: true, floor: false, orbit: false, shadows: false });
    stage.scene.fog = null; stage.shadowPlane.visible = false;
    stage.renderer.domElement.style.position = 'absolute'; stage.renderer.domElement.style.inset = '0';
    stage.camera.position.set(0, 0, 0); stage.camera.lookAt(0, 0, -1); stage.camera.near = 0.01; stage.camera.far = 50;
    let markerSize = 0.1;
    let tracker = await createTracker(video, { markerSize, width: 640 });
    const anchors = {};
    function makeAnchor(id) {
      const spec = MARKERS[id];
      const a = new THREE.Group(), holder = new THREE.Group();
      holder.rotation.x = Math.PI / 2;
      const m = new VehicleModel(spec.type, { hullNo: spec.type === ctx.type ? ctx.hull : '' });
      if (spec.powerpack) {
        m.setHullVisible(false); m.root.updateMatrixWorld(true);
        const b = new THREE.Box3().setFromObject(m.pp), c = b.getCenter(new THREE.Vector3());
        m.root.position.set(-c.x, -b.min.y, -c.z); holder.scale.setScalar(0.07);
      } else holder.scale.setScalar(0.028);
      holder.add(m.root); a.add(holder); a.visible = false;
      stage.scene.add(a);
      applyModel(m);
      return (anchors[id] = { a, m, lost: 99 });
    }
    Object.keys(MARKERS).forEach(id => makeAnchor(+id));
    let frameN = 0, seen = '';
    const offTick = stage.onTick(dt => {
      Object.values(anchors).forEach(x => x.m.update(dt));
      if (frameN++ % 2) return;
      const found = tracker.step(), sz = tracker.size;
      if (sz.vfov && Math.abs(stage.camera.fov - sz.vfov) > 0.1) { stage.camera.fov = sz.vfov; stage.camera.updateProjectionMatrix(); }
      octx.clearRect(0, 0, ov.width, ov.height);
      const sx = ov.width / sz.W, sy = ov.height / sz.H;
      Object.values(anchors).forEach(x => x.lost++);
      found.forEach(f => {
        octx.strokeStyle = MARKERS[f.id] ? '#E8571B' : 'rgba(255,255,255,.5)'; octx.lineWidth = 2; octx.beginPath();
        f.corners.forEach((p, i) => (i ? octx.lineTo(p.x * sx, p.y * sy) : octx.moveTo(p.x * sx, p.y * sy))); octx.closePath(); octx.stroke();
        octx.fillStyle = '#E8571B'; octx.font = '11px IBM Plex Mono'; octx.fillText(`ID ${f.id}${MARKERS[f.id] ? ' · ' + MARKERS[f.id].label : ''}`, f.corners[0].x * sx, f.corners[0].y * sy - 6);
        const an = anchors[f.id]; if (!an) return;
        applyPose(an.a, f.pose.R, f.pose.t, THREE, 0.55); an.a.visible = true; an.lost = 0;
      });
      Object.values(anchors).forEach(x => { if (x.lost > 12) { x.a.visible = false; x.a.userData.tracked = false; } });
      const s = found.filter(f => MARKERS[f.id]).map(f => f.id).join(',');
      if (s !== seen) { seen = s; const hint = $('[data-mk]', page); if (hint) hint.textContent = s ? `Tracking marker ${s}` : 'Point the camera at a printed marker'; }
    });
    // tap → pick component
    const onTap = e => {
      const r = stage.renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      const rc = new THREE.Raycaster(); rc.setFromCamera(ndc, stage.camera);
      const objs = Object.values(anchors).filter(x => x.a.visible).flatMap(x => x.m.pickables);
      const hit = rc.intersectObjects(objs, false).find(h => h.object.userData.pick !== false && h.object.userData.comp !== 'hull');
      if (hit) { ctx.comp = hit.object.userData.comp; ctx.proc = null; refreshModels(); renderHud(); }
    };
    stage.renderer.domElement.addEventListener('pointerup', onTap);
    vp.appendChild(el('<div class="vp-hud tl" style="top:64px;color:#E6DEC6"><span class="reticle-hint" data-mk>Point the camera at a printed marker</span></div>'));
    return {
      models: () => Object.values(anchors).map(x => x.m),
      rebuild() { /* marker id decides the vehicle type */ },
      buttons: () => `<a class="btn sm" href="#/markers">${icon('printer', 'sm')}Markers</a><button class="btn sm" data-xr="size">${icon('ruler', 'sm')}${Math.round(markerSize * 100)} cm</button>`,
      action(a) { if (a === 'size') { markerSize = markerSize === 0.1 ? 0.15 : markerSize === 0.15 ? 0.05 : 0.1; createTracker(video, { markerSize, width: 640 }).then(t => { tracker = t; }); Object.values(anchors).forEach(x => (x.a.userData.tracked = false)); renderHud(); toast({ title: `Marker size ${Math.round(markerSize * 100)} cm`, body: 'Measure the black square edge on your print.', timeout: 2500 }); } },
      stop() { offTick(); ro.disconnect(); stage.renderer.domElement.removeEventListener('pointerup', onTap); stream.getTracks().forEach(t => t.stop()); stage.dispose(); vp.innerHTML = ''; },
    };
  }

  // ---------------- 3. Inspection camera ----------------
  async function startInspect() {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
    vp.innerHTML = '<video playsinline muted autoplay></video><canvas class="overlay"></canvas>';
    const video = $('video', vp), ov = $('canvas', vp), octx = ov.getContext('2d');
    video.srcObject = stream; await video.play();
    const insp = createInspector();
    const mask = document.createElement('canvas'), mctx = mask.getContext('2d');
    let sens = 0.5, last = null, showMask = true, timer = 0;
    const tick = () => {
      if (!video.videoWidth) return;
      ov.width = vp.clientWidth; ov.height = vp.clientHeight;
      const r = insp.analyse(video, sens); if (!r) return; last = r;
      const sc = Math.max(ov.width / video.videoWidth, ov.height / video.videoHeight);
      const dw = video.videoWidth * sc, dh = video.videoHeight * sc, ox = (ov.width - dw) / 2, oy = (ov.height - dh) / 2;
      octx.clearRect(0, 0, ov.width, ov.height);
      if (showMask) {
        mask.width = r.W; mask.height = r.H;
        const img = mctx.createImageData(r.W, r.H), cols = [[0, 0, 0, 0], [232, 87, 27, 120], [60, 154, 200, 120], [217, 154, 30, 110]];
        for (let p = 0; p < r.cls.length; p++) img.data.set(cols[r.cls[p]], p * 4);
        mctx.putImageData(img, 0, 0);
        octx.imageSmoothingEnabled = false; octx.drawImage(mask, ox, oy, dw, dh);
      }
      r.boxes.forEach(b => {
        const d = DEFECT_CLASSES.find(x => x.id === b.cls);
        octx.strokeStyle = d.color; octx.lineWidth = 2.5; octx.strokeRect(ox + b.x * dw, oy + b.y * dh, b.w * dw, b.h * dh);
        octx.fillStyle = d.color; octx.fillRect(ox + b.x * dw - 1, oy + b.y * dh - 18, octx.measureText(d.name).width + 52, 18);
        octx.fillStyle = '#fff'; octx.font = '11px IBM Plex Mono'; octx.fillText(`${d.name} ${(b.area * 100).toFixed(1)}%`, ox + b.x * dw + 4, oy + b.y * dh - 5);
      });
      const cov = $('[data-cov]', page);
      if (cov) cov.innerHTML = DEFECT_CLASSES.map(d => { const a = r.coverage[d.id]; return `<div class="band-row" style="grid-template-columns:150px 1fr 90px;color:#E6DEC6"><span>${esc(d.name)}</span><div class="b" style="background:rgba(230,222,198,.15)"><i style="width:${Math.min(100, a * 400)}%;background:${d.color}"></i></div><span class="v">${(a * 100).toFixed(1)}% · ${severity(a)}</span></div>`; }).join('');
    };
    timer = setInterval(tick, 140);
    $('[data-card]', page).innerHTML = '';
    return {
      models: () => [],
      rebuild() {},
      _sens(v) { sens = v; },
      buttons: () => `<div class="xr-card" style="max-width:none;width:100%"><div data-cov></div><div class="slider-row" style="grid-template-columns:90px 1fr 40px;margin-top:6px;color:#C9C3A4"><span class="fig-cap" style="color:#A6A488">Sensitivity</span><input type="range" min="0" max="1" step="0.05" value="${sens}" data-sens><output class="mono">${sens.toFixed(2)}</output></div>
        <div class="row wrap" style="gap:6px;margin-top:8px"><select class="input" data-where style="width:auto;height:32px"><option value="">Location…</option>${COMPONENTS.map(c => `<option value="${c.id}" ${ctx.comp === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select><input class="input" data-note placeholder="Note (optional)" style="flex:1;min-width:120px;height:32px"><button class="btn sm ${showMask ? 'on' : ''}" data-xr="mask">${icon('layers', 'sm')}Mask</button><button class="btn sm accent" data-xr="capture">${icon('camera', 'sm')}Capture defect</button></div>
        <p class="mono" style="font-size:10.5px;color:#8A8970;margin:6px 0 0">Heuristic colour segmentation — flags candidates for a human inspector to confirm.</p></div>`,
      async action(a) {
        if (a === 'mask') { showMask = !showMask; renderHud(); }
        if (a === 'capture') {
          const c = document.createElement('canvas'), k = Math.min(1, 960 / video.videoWidth);
          c.width = video.videoWidth * k; c.height = video.videoHeight * k;
          const cx = c.getContext('2d'); cx.drawImage(video, 0, 0, c.width, c.height);
          (last?.boxes || []).forEach(b => { const d = DEFECT_CLASSES.find(x => x.id === b.cls); cx.strokeStyle = d.color; cx.lineWidth = 3; cx.strokeRect(b.x * c.width, b.y * c.height, b.w * c.width, b.h * c.height); });
          const findings = DEFECT_CLASSES.map(d => ({ cls: d.id, name: d.name, area: +(last?.coverage[d.id] || 0).toFixed(4), severity: severity(last?.coverage[d.id] || 0) })).filter(f => f.severity !== 'none');
          const rec = await api.post('/api/defects', { image: c.toDataURL('image/jpeg', 0.78), vehicle: ctx.vehicle || null, comp: $('[data-where]', page)?.value || null, note: $('[data-note]', page)?.value || '', findings, by: state.me?.name || 'Guest' });
          toast({ title: `Defect logged · ${rec.id}`, body: findings.length ? esc(findings.map(f => `${f.name} (${f.severity})`).join(', ')) : 'No automatic findings — photo saved with your note.', level: 'ok' });
          speak('Defect captured.');
        }
      },
      stop() { clearInterval(timer); stream.getTracks().forEach(t => t.stop()); vp.innerHTML = ''; },
    };
  }

  // ---------------- 4. 3D preview ----------------
  async function startPreview() {
    vp.style.background = 'radial-gradient(90% 70% at 50% 40%, #2c3220, #0d0f09)';
    const viewer = createViewer(vp, { type: ctx.type, hullNo: ctx.hull, onPick: h => { if (h && h.comp !== 'hull') { ctx.comp = h.comp; ctx.proc = null; refreshModels(); renderHud(); viewer.focus(h.comp); } } });
    viewer.stage.scene.fog = null;
    return {
      models: () => [viewer.model],
      rebuild() { viewer.setType(ctx.type, ctx.hull); },
      focus() { const s = ctx.proc ? PROC_BY_ID[ctx.proc].steps[ctx.step].part : ctx.comp; viewer.focus(s); },
      buttons: () => `<button class="btn sm" data-xr="frame">${icon('rotate-ccw', 'sm')}Overview</button>`,
      action(a) { if (a === 'frame') viewer.frameAll(); },
      stop() { viewer.dispose(); vp.style.background = ''; vp.innerHTML = ''; },
    };
  }

  root.addEventListener('click', e => { const b = e.target.closest('[data-xr]'); if (b && cur?.action) cur.action(b.dataset.xr); });

  // live fleet health, casts, voice
  const offF = on('fleet', () => { if (ctx.vehicle && cur) { cur.models().forEach(m => m.setHeat(ctx.heat ? health() : null)); } });
  const offC = on('cast', m => {
    if (!ctx.follow) return;
    const p = m.payload || {};
    if (p.vehicle) setVehicle(p.vehicle); else if (p.type && p.type !== ctx.type) { ctx.type = p.type; cur?.rebuild?.(); }
    if (p.proc) { ctx.proc = p.proc; ctx.step = p.step || 0; ctx.comp = null; }
    else if ('comp' in p) { ctx.comp = p.comp; ctx.proc = null; }
    refreshModels(); renderHud(); cur?.focus?.();
    toast({ title: `Cast from ${m.fromName}`, body: esc(p.label || ''), level: 'signal', timeout: 4000 });
    if (p.proc) stepTo(ctx.step); else if (p.comp) speak(COMPONENT_BY_ID[p.comp]?.name || '');
    if (!mode) start('preview');
  });
  const offV = registerVoice([
    { re: /^(next|next step)$/, label: 'next step', run: () => ctx.proc && stepTo(ctx.step + 1) },
    { re: /^(back|previous|previous step)$/, label: 'previous step', run: () => ctx.proc && stepTo(ctx.step - 1) },
    { phrases: ['repeat'], label: 'repeat step', run: () => ctx.proc && stepTo(ctx.step) },
    { phrases: ['explode'], label: 'explode', run: () => { ctx.explode = true; refreshModels(); renderHud(); } },
    { phrases: ['assemble', 'collapse'], label: 'assemble', run: () => { ctx.explode = false; refreshModels(); renderHud(); } },
    { phrases: ['x-ray', 'xray', 'x ray'], label: 'x-ray', run: () => { ctx.xray = !ctx.xray; refreshModels(); renderHud(); } },
    { phrases: ['capture', 'take photo', 'log defect'], label: 'capture defect', run: () => mode === 'inspect' && cur.action('capture') },
  ]);

  // sensitivity live binding for inspect mode
  root.addEventListener('input', e => { if (e.target.matches('[data-sens]') && mode === 'inspect') { e.target.nextElementSibling.textContent = (+e.target.value).toFixed(2); cur?._sens?.(+e.target.value); } });

  if (query.mode && ['marker', 'inspect', 'preview'].includes(query.mode)) start(query.mode); else launch();
  return () => { cur?.stop(); offF(); offC(); offV(); };
}
