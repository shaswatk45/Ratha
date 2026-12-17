// RATHA — camera inspection aid: HSV colour segmentation for visual defect candidates.
// Heuristic computer vision (no training data): flags corrosion-coloured, coolant-coloured
// and dark fluid-stain regions for a human inspector to confirm. Runs per frame on-device.
export const DEFECT_CLASSES = [
  { id: 'corrosion', name: 'Corrosion / rust', color: '#E8571B', comp: null },
  { id: 'coolant', name: 'Coolant trace (green/pink)', color: '#3C9AC8', comp: 'cooling' },
  { id: 'stain', name: 'Dark fluid stain', color: '#D99A1E', comp: 'hydraulics' },
];

function rgb2hsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) { h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
  return [h, mx ? d / mx : 0, mx];
}

export function createInspector({ W = 192, H = 144, cell = 12 } = {}) {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  const GX = Math.floor(W / cell), GY = Math.floor(H / cell);
  return {
    /** Analyse a video frame. sensitivity 0..1. Returns { coverage:{cls:%}, boxes:[{cls,x,y,w,h,area}], mask } (box coords normalised 0..1). */
    analyse(video, sensitivity = 0.5) {
      const vw = video.videoWidth, vh = video.videoHeight;
      if (!vw) return null;
      ctx.drawImage(video, 0, 0, W, H);
      const { data } = ctx.getImageData(0, 0, W, H);
      // global brightness for the stain rule (relative darkness)
      let sumV = 0;
      for (let i = 0; i < data.length; i += 16) sumV += Math.max(data[i], data[i + 1], data[i + 2]);
      const meanV = sumV / (data.length / 16) / 255;
      const k = 0.6 + sensitivity * 0.8;
      const cls = new Uint8Array(W * H);
      const counts = [0, 0, 0];
      for (let p = 0, i = 0; p < W * H; p++, i += 4) {
        const [h, s, v] = rgb2hsv(data[i], data[i + 1], data[i + 2]);
        let c = 0;
        if (h >= 8 && h <= 32 && s > 0.42 / k && v > 0.18 && v < 0.82) c = 1;                         // orange-brown rust
        else if (((h >= 75 && h <= 165) || (h >= 300 && h <= 345)) && s > 0.48 / k && v > 0.25) c = 2;  // glycol colours
        else if (v < meanV * 0.38 * k && v < 0.28 && s < 0.55) c = 3;                                    // dark wet-looking stain
        if (c) { cls[p] = c; counts[c - 1]++; }
      }
      // cell grid → connected components → boxes
      const grid = new Uint8Array(GX * GY);
      for (let gy = 0; gy < GY; gy++) for (let gx = 0; gx < GX; gx++) {
        const n = [0, 0, 0, 0];
        for (let y = gy * cell; y < (gy + 1) * cell; y++) for (let x = gx * cell; x < (gx + 1) * cell; x++) n[cls[y * W + x]]++;
        let best = 0; for (let c = 1; c <= 3; c++) if (n[c] > n[best] || best === 0 && n[c] > 0) best = c;
        if (best && n[best] / (cell * cell) > 0.34) grid[gy * GX + gx] = best;
      }
      const seen = new Uint8Array(GX * GY), boxes = [];
      for (let s0 = 0; s0 < GX * GY; s0++) {
        if (!grid[s0] || seen[s0]) continue;
        const c = grid[s0], stack = [s0];
        let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, n = 0;
        seen[s0] = 1;
        while (stack.length) {
          const q = stack.pop(), qx = q % GX, qy = (q / GX) | 0;
          n++; x0 = Math.min(x0, qx); y0 = Math.min(y0, qy); x1 = Math.max(x1, qx); y1 = Math.max(y1, qy);
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = qx + dx, ny = qy + dy, nq = ny * GX + nx;
            if (nx >= 0 && ny >= 0 && nx < GX && ny < GY && !seen[nq] && grid[nq] === c) { seen[nq] = 1; stack.push(nq); }
          }
        }
        if (n >= 2) boxes.push({ cls: DEFECT_CLASSES[c - 1].id, x: x0 / GX, y: y0 / GY, w: (x1 - x0 + 1) / GX, h: (y1 - y0 + 1) / GY, area: n / (GX * GY) });
      }
      boxes.sort((a, b) => b.area - a.area);
      const total = W * H;
      return { coverage: Object.fromEntries(DEFECT_CLASSES.map((d, i) => [d.id, counts[i] / total])), boxes: boxes.slice(0, 8), cls, W, H };
    },
  };
}

export const severity = a => (a < 0.01 ? 'none' : a < 0.05 ? 'minor' : a < 0.15 ? 'moderate' : 'severe');
