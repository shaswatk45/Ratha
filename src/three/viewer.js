// RATHA — reusable vehicle viewer: stage + vehicle model + numbered callouts + picking.
import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { createStage } from './stage.js';
import { VehicleModel, PART_LABELS, COMP_NUM } from './vehicle.js';
import { COMPONENTS, COMPONENT_BY_ID } from '../../shared/catalog.js';
import { esc } from '../core/dom.js';

export function createViewer(container, { type = 'APC', hullNo = '', callouts = true, autoRotate = false, onPick, onHover, stageOpts = {} } = {}) {
  const stage = createStage(container, stageOpts);
  let model = null, labels = [], showLabels = callouts, health = null;
  let hoverPart = null;

  function build(t, hn) {
    if (model) {
      stage.scene.remove(model.root);
      model.root.traverse(o => { o.geometry?.dispose?.(); });
      stage.pickables.length = 0;
      labels.forEach(l => l.removeFromParent());
      labels = [];
    }
    model = new VehicleModel(t, { hullNo: hn });
    stage.scene.add(model.root);
    stage.pickables.push(...model.pickables);
    model.root.updateMatrixWorld(true);
    // numbered callouts anchored inside each component group (they follow explode)
    for (const c of COMPONENTS) {
      const g = model.comps[c.id];
      if (!g) continue;
      const box = new THREE.Box3().setFromObject(g);
      const ctr = box.getCenter(new THREE.Vector3());
      if (c.id === 'running') ctr.set(ctr.x + 1.2, box.max.y + 0.05, box.max.z);
      else ctr.y = box.max.y + 0.12;
      const div = document.createElement('div');
      div.className = 'callout-label';
      div.dataset.comp = c.id;
      div.innerHTML = `<span class="bal">${COMP_NUM[c.id]}</span><span class="txt">${esc(c.name)}</span>`;
      div.addEventListener('click', e => { e.stopPropagation(); onPick && onPick({ comp: c.id, part: c.id, label: true }); });
      const o = new CSS2DObject(div);
      o.position.copy(g.worldToLocal(ctr.clone()));
      g.add(o);
      labels.push(o);
    }
    setLabels(showLabels);
    stage.onTheme(n => model.setTheme(n));
    if (health) setHealthStates(health);
  }

  function setLabels(on) { showLabels = on; labels.forEach(l => { l.visible = on; l.element.style.display = on ? '' : 'none'; }); }
  function setHealthStates(h) {
    health = h;
    labels.forEach(l => {
      const v = h ? h[l.element.dataset.comp] : null;
      l.element.classList.toggle('bad', v != null && v < 0.45);
      l.element.classList.toggle('warn', v != null && v >= 0.45 && v < 0.75);
    });
  }
  function setHotLabel(comp) { labels.forEach(l => { l.element.classList.toggle('hot', l.element.dataset.comp === comp); l.element.classList.toggle('show', l.element.dataset.comp === comp); }); }

  build(type, hullNo);
  const frameAll = (ms = 900) => stage.frame(model.root, { pad: 1.05, dir: new THREE.Vector3(1, 0.55, 1.1), ms });
  frameAll(0);

  // ---- picking ----
  let down = null;
  const el = stage.renderer.domElement;
  const pd = e => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; };
  const pu = e => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    if (moved > 6) return;
    const hit = stage.pick(e);
    onPick && onPick(hit ? { comp: hit.object.userData.comp, part: hit.object.userData.part, point: hit.point } : null);
  };
  const pm = e => {
    if (!onHover || e.buttons) return;
    const hit = stage.pick(e);
    const p = hit ? hit.object.userData.part : null;
    if (p !== hoverPart) { hoverPart = p; onHover(hit ? { comp: hit.object.userData.comp, part: p, label: PART_LABELS[p] || COMPONENT_BY_ID[hit.object.userData.comp]?.name || 'Hull' } : null, e); }
    el.style.cursor = hit && hit.object.userData.comp !== 'hull' ? 'pointer' : '';
  };
  el.addEventListener('pointerdown', pd);
  el.addEventListener('pointerup', pu);
  el.addEventListener('pointermove', pm);

  // ---- auto-rotate & update ----
  stage.controls.autoRotate = autoRotate;
  stage.controls.autoRotateSpeed = 0.6;
  const offTick = stage.onTick(dt => model.update(dt));

  function focus(id, { ms = 900 } = {}) {
    if (!id) return frameAll(ms);
    const comp = id.includes('.') ? id.split('.')[0] : id;
    const target = model.comps[comp] && !id.includes('.') ? model.comps[comp] : model.objectFor(id);
    const box = new THREE.Box3().setFromObject(target);
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3());
    const dir = c.clone().sub(model.root.position).setY(0);
    if (dir.lengthSq() < 0.01) dir.set(1, 0, 1);
    dir.normalize().add(new THREE.Vector3(0, 0.75, 0)).normalize();
    stage.frame(target, { pad: comp === 'running' ? 1.0 : id.includes('.') ? 3.2 : 1.9, dir, ms });   // single parts: keep surrounding context in view
  }

  return {
    stage, get model() { return model; },
    setType(t, hn = '') { if (model?.type === t && model.hullNo === hn) return; build(t, hn); frameAll(600); },
    setLabels, setHealthStates, setHotLabel, focus, frameAll,
    dispose() { offTick(); el.removeEventListener('pointerdown', pd); el.removeEventListener('pointerup', pu); el.removeEventListener('pointermove', pm); stage.dispose(); },
  };
}
