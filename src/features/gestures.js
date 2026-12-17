// RATHA — touch-free hand-gesture control (MediaPipe Hand Landmarker, runs locally in the browser).
// Pinch + move = orbit, pinch spread/close with two hands = zoom, open palm = explode, fist = assemble.
// Rationale: technicians wearing gloves / with dirty hands can drive the 3D manual without touching it.
import { el } from '../core/dom.js';

const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const LINKS = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function classify(lm) {
  const palm = dist(lm[0], lm[9]) || 1e-3;
  const ext = [8, 12, 16, 20].map(t => dist(lm[t], lm[0]) / palm > 1.55).filter(Boolean).length;
  const pinch = dist(lm[4], lm[8]) / palm < 0.32;
  if (pinch) return 'pinch';
  if (ext >= 4) return 'palm';
  if (ext === 0) return 'fist';
  return 'other';
}

export async function startGestures(container, { onRotate, onZoom, onPalm, onFist } = {}) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera API unavailable (needs HTTPS or localhost).');
  const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision');
  const fileset = await FilesetResolver.forVisionTasks('/vendor/mediapipe');
  const lmk = await HandLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath: MODEL, delegate: 'GPU' }, runningMode: 'VIDEO', numHands: 2 });
  const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240, facingMode: 'user' }, audio: false });
  const box = container.appendChild(el(`<div class="gest-cam"><video playsinline muted></video><canvas width="320" height="240"></canvas><div class="lbl">Show your hand…</div></div>`));
  const video = box.querySelector('video'), cv = box.querySelector('canvas'), ctx = cv.getContext('2d'), lbl = box.querySelector('.lbl');
  video.srcObject = stream; await video.play();

  let running = true, last = null, hold = { g: null, t: 0, fired: false }, lastTs = -1, prevSpread = null;
  const loop = () => {
    if (!running) return;
    const ts = performance.now();
    if (video.readyState >= 2 && ts !== lastTs) {
      lastTs = ts;
      const res = lmk.detectForVideo(video, ts);
      ctx.clearRect(0, 0, 320, 240);
      const hands = res.landmarks || [];
      hands.forEach(lm => {
        ctx.strokeStyle = '#E8571B'; ctx.lineWidth = 2;
        LINKS.forEach(([a, b]) => { ctx.beginPath(); ctx.moveTo(lm[a].x * 320, lm[a].y * 240); ctx.lineTo(lm[b].x * 320, lm[b].y * 240); ctx.stroke(); });
        ctx.fillStyle = '#fff'; lm.forEach(p => { ctx.beginPath(); ctx.arc(p.x * 320, p.y * 240, 2.2, 0, 7); ctx.fill(); });
      });
      if (hands.length === 2 && classify(hands[0]) === 'pinch' && classify(hands[1]) === 'pinch') {
        const s = dist(hands[0][8], hands[1][8]);
        if (prevSpread) onZoom && onZoom(prevSpread / s);
        prevSpread = s; lbl.textContent = 'Two-hand pinch · zoom'; last = null;
      } else if (hands.length) {
        prevSpread = null;
        const lm = hands[0], g = classify(lm);
        lbl.textContent = { pinch: 'Pinch · orbit', palm: 'Open palm · explode', fist: 'Fist · assemble', other: 'Hand detected' }[g];
        if (g === 'pinch') {
          const p = { x: (lm[4].x + lm[8].x) / 2, y: (lm[4].y + lm[8].y) / 2 };
          if (last) onRotate && onRotate(-(p.x - last.x), p.y - last.y);   // mirrored preview → invert x
          last = p;
        } else last = null;
        if (g !== hold.g) hold = { g, t: ts, fired: false };
        else if (!hold.fired && ts - hold.t > 650) {
          hold.fired = true;
          if (g === 'palm') onPalm && onPalm();
          if (g === 'fist') onFist && onFist();
        }
      } else { last = null; prevSpread = null; lbl.textContent = 'Show your hand…'; }
    }
    requestAnimationFrame(loop);
  };
  loop();
  return {
    stop() { running = false; stream.getTracks().forEach(t => t.stop()); lmk.close(); box.remove(); },
  };
}
