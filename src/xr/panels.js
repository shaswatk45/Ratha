// Panels for the headset: text drawn on a canvas and hung in the 3D scene. Shared by the VR base and the AR view.
import * as THREE from 'three';
import { healthCss } from '../core/dom.js';

export function canvasPanel(w, h, pxPerM = 320) {
  const c = document.createElement('canvas'); c.width = Math.round(w * pxPerM); c.height = Math.round(h * pxPerM);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, fog: false }));
  // letters are nearly always drawn smaller than on the canvas: half a step towards the finer copy keeps their edges crisp
  mesh.material.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', 'diffuseColor *= texture2D(map, vMapUv, -0.6);'); };
  return { c, g: c.getContext('2d'), tex, mesh, s: pxPerM / 100 };
}
export const F = (g, size, fam = 'Barlow Condensed', weight = 600) => (g.font = `${weight} ${size}px "${fam}"`);
export function wrap(g, text, x, y, maxW, lh) {
  const words = String(text).split(' '); let line = '';
  for (const w of words) { const t = line ? line + ' ' + w : w; if (g.measureText(t).width > maxW && line) { g.fillText(line, x, y); y += lh; line = w; } else line = t; }
  if (line) g.fillText(line, x, y);
  return y + lh;
}
export function plate(g, W, H, dark = false) {
  g.clearRect(0, 0, W, H);
  g.fillStyle = dark ? 'rgba(20,23,15,.94)' : '#F6F1E3'; g.fillRect(0, 0, W, H);
  g.strokeStyle = dark ? 'rgba(230,222,198,.35)' : '#1E2117'; g.lineWidth = 4; g.strokeRect(8, 8, W - 16, H - 16);
  g.fillStyle = '#E8571B';
  [[8, 8], [W - 8, 8], [8, H - 8], [W - 8, H - 8]].forEach(([x, y]) => { g.fillRect(x - 3, y - 3, 30 * Math.sign(W / 2 - x) || 30, 6); g.fillRect(x - 3, y - 3, 6, 30 * Math.sign(H / 2 - y) || 30); });
}

export function drawInfo(p, info) {
  const { c, g } = p, W = c.width, H = c.height, tall = H > 400;   // the card of the VR base is lower than the one of the AR view
  plate(g, W, H, true);
  if (!info) return (p.tex.needsUpdate = true);
  g.fillStyle = '#E8571B'; F(g, 24, 'IBM Plex Mono', 500); g.fillText(info.kicker, 30, 56, W - 60);
  g.fillStyle = '#EFE8D2'; F(g, 48, 'Big Shoulders Stencil Display', 800); g.fillText(info.title.toUpperCase(), 30, 112, W - 60);
  g.fillStyle = '#C9C3A4'; F(g, 28, 'Barlow', 500);
  let y = wrap(g, info.body, 30, 160, W - 60, 36);
  if (info.health != null) {
    g.fillStyle = 'rgba(230,222,198,.15)'; g.fillRect(30, y, W - 60, 22);
    g.fillStyle = healthCss(info.health); g.fillRect(30, y, (W - 60) * info.health, 22);
    g.fillStyle = '#EFE8D2'; F(g, 24, 'IBM Plex Mono', 500); g.fillText(`HEALTH ${Math.round(info.health * 100)}%`, 30, y + 56);
    y += tall ? 84 : 70;
  }
  if (info.foot) { g.fillStyle = info.footColor || '#A6A488'; F(g, 30, 'Barlow Condensed', 700); const n = Math.round((wrap(g, info.foot, -9999, 0, W - 60, 34)) / 34); wrap(g, info.foot, 30, Math.max(y + 10, tall ? H - 36 - (n - 1) * 34 : H - 70), W - 60, 34); }
  p.tex.needsUpdate = true;
}
