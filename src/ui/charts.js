// RATHA chart kit — canvas line/scatter charts with crosshair tooltips, plus small SVG/HTML marks.
// Rules (dataviz method): one y-axis, 2px lines, recessive grid, legend for ≥2 series,
// text in text tokens (never series colour), status colours only for thresholds.
import { esc } from '../core/dom.js';

const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
export const resolveColor = c => (c?.startsWith('--') ? css(c) : c?.startsWith('var(') ? css(c.slice(4, -1)) : c);

function niceTicks(min, max, n = 5) {
  const span = max - min || 1;
  const step0 = span / n, mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => span / s <= n) || mag * 10;
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}

const themeWatchers = new Set();
new MutationObserver(() => themeWatchers.forEach(f => f())).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

/**
 * lineChart(container, opts) → { update(opts), destroy() }
 * opts: { series:[{name,color,data:[[x,y]],band:[[x,lo,hi]],dash,points,width}], height,
 *         xFmt, yFmt, yMin, yMax, xMin, xMax, thresholds:[{y,label,kind}], diag:boolean, xLabel, yLabel, legend }
 */
export function lineChart(container, opts) {
  container.classList.add('chart');
  container.innerHTML = '<div class="chart-legend"></div><div class="chart-area"><canvas></canvas><div class="chart-tip hidden"></div></div>';
  const area = container.querySelector('.chart-area'), cv = container.querySelector('canvas'), tip = container.querySelector('.chart-tip'), leg = container.querySelector('.chart-legend');
  const ctx = cv.getContext('2d');
  let o = opts, hoverX = null, geom = null;

  function draw() {
    const W = area.clientWidth, H = o.height || 220, dpr = Math.min(2, devicePixelRatio || 1);
    if (!W) return;
    cv.width = W * dpr; cv.height = H * dpr; cv.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const ser = o.series.filter(s => s.data?.length || s.band?.length);
    const showLegend = o.legend !== false && ser.filter(s => !s.noLegend).length >= 2;
    leg.innerHTML = showLegend ? ser.filter(s => !s.noLegend).map(s => `<span><i style="background:${resolveColor(s.color)};${s.dash ? 'height:0;border-top:2px dashed ' + resolveColor(s.color) + ';background:none' : ''}"></i>${esc(s.name)}</span>`).join('') : '';
    let xs = [], ys = [];
    ser.forEach(s => { s.data?.forEach(p => { xs.push(p[0]); ys.push(p[1]); }); s.band?.forEach(b => { xs.push(b[0]); ys.push(b[1], b[2]); }); });
    (o.thresholds || []).forEach(t => ys.push(t.y));
    ys = ys.filter(v => v != null && isFinite(v));
    if (!xs.length) { ctx.fillStyle = css('--ink-3'); ctx.font = '11px "IBM Plex Mono"'; ctx.fillText('no data', 12, 20); return; }
    let x0 = o.xMin ?? Math.min(...xs), x1 = o.xMax ?? Math.max(...xs);
    let y0 = o.yMin ?? Math.min(...ys), y1 = o.yMax ?? Math.max(...ys);
    if (o.yMin == null || o.yMax == null) { const pad = (y1 - y0) * 0.08 || 1; if (o.yMin == null) y0 -= pad; if (o.yMax == null) y1 += pad; }
    if (x1 === x0) x1 = x0 + 1;
    const yt = niceTicks(y0, y1, Math.max(3, Math.floor(H / 48)));
    const yFmt = o.yFmt || (v => +v.toFixed(2));
    ctx.font = '10.5px "IBM Plex Mono", monospace';
    const ml = Math.max(...yt.map(v => ctx.measureText(String(yFmt(v))).width)) + 14, mr = o.mr ?? 12, mt = 8, mb = o.xLabel ? 34 : 22;
    const X = x => ml + ((x - x0) / (x1 - x0)) * (W - ml - mr);
    const Y = y => mt + (1 - (y - y0) / (y1 - y0)) * (H - mt - mb);
    geom = { X, Y, x0, x1, ml, mr, W, H, mt, mb, ser };

    // grid + y axis
    ctx.strokeStyle = css('--rule-2'); ctx.lineWidth = 1; ctx.fillStyle = css('--ink-3'); ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    yt.forEach(v => { const y = Math.round(Y(v)) + 0.5; if (y < mt - 1 || y > H - mb + 1) return; ctx.beginPath(); ctx.moveTo(ml, y); ctx.lineTo(W - mr, y); ctx.stroke(); ctx.fillText(yFmt(v), ml - 6, y); });
    const xt = niceTicks(x0, x1, Math.max(3, Math.floor(W / 90)));
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    const xFmt = o.xFmt || (v => +v.toFixed(1));
    xt.forEach(v => { const x = X(v); if (x < ml - 1 || x > W - mr + 1) return; ctx.fillText(xFmt(v), x, H - mb + 6); });
    ctx.strokeStyle = css('--ink'); ctx.globalAlpha = 0.6; ctx.beginPath(); ctx.moveTo(ml, H - mb + 0.5); ctx.lineTo(W - mr, H - mb + 0.5); ctx.stroke(); ctx.globalAlpha = 1;
    if (o.xLabel) { ctx.fillStyle = css('--ink-3'); ctx.fillText(o.xLabel, ml + (W - ml - mr) / 2, H - 14); }

    // thresholds (status colours, dashed, labelled)
    (o.thresholds || []).forEach(t => {
      const y = Y(t.y);
      if (y < mt || y > H - mb) return;
      ctx.strokeStyle = css(t.kind === 'crit' ? '--red' : t.kind === 'warn' ? '--amber' : '--ink-3');
      ctx.setLineDash([5, 4]); ctx.lineWidth = 1.25; ctx.beginPath(); ctx.moveTo(ml, y); ctx.lineTo(W - mr, y); ctx.stroke(); ctx.setLineDash([]);
      if (t.label) { ctx.fillStyle = css('--ink-2'); ctx.textAlign = 'right'; ctx.textBaseline = 'bottom'; ctx.fillText(t.label, W - mr - 2, y - 2); }
    });
    if (o.diag) { ctx.strokeStyle = css('--ink-3'); ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(X(Math.max(x0, y0)), Y(Math.max(x0, y0))); ctx.lineTo(X(Math.min(x1, y1)), Y(Math.min(x1, y1))); ctx.stroke(); ctx.setLineDash([]); }

    ctx.save(); ctx.beginPath(); ctx.rect(ml, mt - 2, W - ml - mr, H - mt - mb + 4); ctx.clip();
    // bands
    ser.forEach(s => {
      if (!s.band?.length) return;
      ctx.fillStyle = resolveColor(s.color); ctx.globalAlpha = s.bandAlpha ?? 0.16;
      ctx.beginPath();
      s.band.forEach((b, i) => (i ? ctx.lineTo(X(b[0]), Y(b[2])) : ctx.moveTo(X(b[0]), Y(b[2]))));
      [...s.band].reverse().forEach(b => ctx.lineTo(X(b[0]), Y(b[1])));
      ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1;
    });
    // lines / points
    ser.forEach(s => {
      if (!s.data?.length) return;
      const col = resolveColor(s.color);
      if (s.points) {
        ctx.fillStyle = col; ctx.globalAlpha = s.alpha ?? 0.6;
        s.data.forEach(p => { ctx.beginPath(); ctx.arc(X(p[0]), Y(p[1]), s.r || 3, 0, Math.PI * 2); ctx.fill(); });
        ctx.globalAlpha = 1; return;
      }
      ctx.strokeStyle = col; ctx.lineWidth = s.width || 2; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      if (s.dash) ctx.setLineDash([6, 4]);
      ctx.beginPath();
      let started = false;
      s.data.forEach(p => { if (p[1] == null) { started = false; return; } const x = X(p[0]), y = Y(p[1]); if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y); });
      ctx.stroke(); ctx.setLineDash([]);
      if (s.endDot) { const p = s.data[s.data.length - 1]; ctx.fillStyle = col; ctx.beginPath(); ctx.arc(X(p[0]), Y(p[1]), 4, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = css('--card'); ctx.lineWidth = 2; ctx.stroke(); }
    });
    ctx.restore();

    // crosshair
    if (hoverX != null && !o.noHover) {
      ctx.strokeStyle = css('--ink'); ctx.globalAlpha = 0.45; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(Math.round(X(hoverX)) + 0.5, mt); ctx.lineTo(Math.round(X(hoverX)) + 0.5, H - mb); ctx.stroke(); ctx.globalAlpha = 1;
      ser.forEach(s => {
        if (!s.data?.length || s.points) return;
        const p = nearest(s.data, hoverX);
        if (!p || p[1] == null) return;
        ctx.fillStyle = resolveColor(s.color); ctx.beginPath(); ctx.arc(X(p[0]), Y(p[1]), 4, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = css('--card'); ctx.lineWidth = 2; ctx.stroke();
      });
    }
  }

  function nearest(data, x) {
    let lo = 0, hi = data.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (data[m][0] < x) lo = m; else hi = m; }
    return Math.abs(data[lo][0] - x) < Math.abs(data[hi][0] - x) ? data[lo] : data[hi];
  }

  function onMove(e) {
    if (!geom || o.noHover) return;
    const r = cv.getBoundingClientRect(), px = e.clientX - r.left;
    if (px < geom.ml || px > geom.W - geom.mr) { leave(); return; }
    hoverX = geom.x0 + ((px - geom.ml) / (geom.W - geom.ml - geom.mr)) * (geom.x1 - geom.x0);
    const xFmt = o.tipX || o.xFmt || (v => +v.toFixed(1)), yFmt = o.tipY || o.yFmt || (v => +v.toFixed(2));
    let rows = '';
    geom.ser.forEach(s => {
      if (s.points) return;
      const p = s.data?.length ? nearest(s.data, hoverX) : null;
      const b = s.band?.length ? nearest(s.band, hoverX) : null;
      if (p && p[1] != null) rows += `<div><i style="background:${resolveColor(s.color)}"></i>${esc(s.name)} <b>${yFmt(p[1])}</b>${b ? ` <span class="dim">[${yFmt(b[1])}–${yFmt(b[2])}]</span>` : ''}</div>`;
      if (p) hoverX = p[0];
    });
    tip.innerHTML = `<div class="dim">${esc(o.xName || 'x')} ${xFmt(hoverX)}</div>${rows}`;
    tip.classList.remove('hidden');
    const tx = geom.X(hoverX);
    tip.style.left = (tx > geom.W * 0.6 ? tx - tip.offsetWidth - 12 : tx + 12) + 'px';
    tip.style.top = geom.mt + 4 + 'px';
    draw();
  }
  function leave() { hoverX = null; tip.classList.add('hidden'); draw(); }
  cv.addEventListener('pointermove', onMove);
  cv.addEventListener('pointerleave', leave);
  const ro = new ResizeObserver(() => draw());
  ro.observe(area);
  themeWatchers.add(draw);
  draw();
  return {
    update(next) { o = { ...o, ...next }; draw(); },
    destroy() { ro.disconnect(); themeWatchers.delete(draw); },
  };
}

/** Inline SVG sparkline. */
export function sparkSVG(values, { w = 120, h = 30, color = 'var(--ink)', min, max, fill = false, band = null } = {}) {
  const v = values.filter(x => x != null && isFinite(x));
  if (v.length < 2) return `<svg width="${w}" height="${h}"></svg>`;
  const lo = min ?? Math.min(...v), hi = max ?? Math.max(...v), span = hi - lo || 1;
  const pts = values.map((y, i) => [(i / (values.length - 1)) * (w - 4) + 2, h - 3 - ((y - lo) / span) * (h - 6)]);
  const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('');
  const last = pts[pts.length - 1];
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="display:block;overflow:visible">${fill ? `<path d="${d}L${w - 2} ${h}L2 ${h}Z" fill="${color}" opacity=".12"/>` : ''}<path d="${d}" fill="none" stroke="${color}" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${last[0]}" cy="${last[1]}" r="2.6" fill="${color}"/></svg>`;
}

/** Semi-circular gauge (0..1) with status colour. */
export function gaugeSVG(value, { size = 140, label = '', sub = '' } = {}) {
  const v = Math.max(0, Math.min(1, value ?? 0));
  const r = size / 2 - 10, cx = size / 2, cy = size / 2 + 4;
  const a0 = Math.PI, a1 = Math.PI + Math.PI * v;
  const p = a => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  const [sx, sy] = p(a0), [ex, ey] = p(a1), [fx, fy] = p(2 * Math.PI);
  const col = v >= 0.75 ? 'var(--ok)' : v >= 0.45 ? 'var(--amber)' : 'var(--red)';
  const ticks = Array.from({ length: 11 }, (_, i) => { const a = Math.PI + (Math.PI * i) / 10; const [x1, y1] = [cx + (r + 6) * Math.cos(a), cy + (r + 6) * Math.sin(a)]; const [x2, y2] = [cx + (r + (i % 5 ? 9 : 12)) * Math.cos(a), cy + (r + (i % 5 ? 9 : 12)) * Math.sin(a)]; return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="var(--ink-3)" stroke-width="1"/>`; }).join('');
  return `<svg width="${size}" height="${size / 2 + 26}" viewBox="0 -8 ${size} ${size / 2 + 26}" style="overflow:visible">
    <path d="M${sx} ${sy} A${r} ${r} 0 0 1 ${fx} ${fy}" fill="none" stroke="var(--rule-2)" stroke-width="10"/>
    ${v > 0.001 ? `<path d="M${sx} ${sy} A${r} ${r} 0 0 1 ${ex} ${ey}" fill="none" stroke="${col}" stroke-width="10"/>` : ''}
    ${ticks}
    <text x="${cx}" y="${cy - 8}" text-anchor="middle" font-family="Barlow Condensed" font-weight="700" font-size="${size * 0.24}" fill="var(--ink)">${Math.round(v * 100)}</text>
    <text x="${cx}" y="${cy + 12}" text-anchor="middle" font-family="IBM Plex Mono" font-size="10" fill="var(--ink-3)">${esc(label)}</text>
    ${sub ? `<text x="${cx}" y="${cy + 24}" text-anchor="middle" font-family="IBM Plex Mono" font-size="9.5" fill="var(--ink-3)">${esc(sub)}</text>` : ''}
  </svg>`;
}

/** Radar (spider) chart for skill mastery, values 0..1. */
export function radarSVG(axes, { size = 280, color = 'var(--s1)', threshold = 0.95 } = {}) {
  const n = axes.length, cx = size / 2, cy = size / 2, r = size / 2 - 46;
  const pt = (i, v) => { const a = -Math.PI / 2 + (i / n) * Math.PI * 2; return [cx + r * v * Math.cos(a), cy + r * v * Math.sin(a)]; };
  const rings = [0.25, 0.5, 0.75, 1].map(k => `<polygon points="${axes.map((_, i) => pt(i, k).join(',')).join(' ')}" fill="none" stroke="var(--rule-2)" stroke-width="1"/>`).join('');
  const thr = `<polygon points="${axes.map((_, i) => pt(i, threshold).join(',')).join(' ')}" fill="none" stroke="var(--ok)" stroke-width="1.2" stroke-dasharray="4 3"/>`;
  const spokes = axes.map((_, i) => { const [x, y] = pt(i, 1); return `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="var(--rule-2)"/>`; }).join('');
  const poly = axes.map((a, i) => pt(i, Math.max(0.02, a.v)).join(',')).join(' ');
  const labels = axes.map((a, i) => { const [x, y] = pt(i, 1.2); return `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="middle" font-family="Barlow Condensed" font-weight="600" font-size="12" letter-spacing=".08em" fill="var(--ink-2)">${esc(a.label.toUpperCase())}</text><text x="${x}" y="${y + 13}" text-anchor="middle" font-family="IBM Plex Mono" font-size="10" fill="var(--ink-3)">${Math.round(a.v * 100)}%</text>`; }).join('');
  const dots = axes.map((a, i) => { const [x, y] = pt(i, Math.max(0.02, a.v)); return `<circle cx="${x}" cy="${y}" r="4" fill="${color}" stroke="var(--card)" stroke-width="2"><title>${esc(a.label)}: ${Math.round(a.v * 100)}% mastery</title></circle>`; }).join('');
  return `<svg width="100%" viewBox="0 0 ${size} ${size}" style="max-width:${size + 40}px;display:block;margin:auto">${rings}${spokes}${thr}<polygon points="${poly}" fill="${color}" fill-opacity=".16" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>${dots}${labels}</svg>`;
}

/** Heatmap table (e.g., confusion matrix). Sequential single hue, row-normalised. */
export function heatmapHTML(matrix, rows, cols, { rowNorm = true, title = '' } = {}) {
  const max = Math.max(...matrix.flat());
  return `<div class="heat-wrap"><table class="heat"><thead><tr><th class="corner">${esc(title)}</th>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${matrix.map((row, i) => {
    const s = row.reduce((a, b) => a + b, 0) || 1;
    return `<tr><th>${esc(rows[i])}</th>${row.map((v, j) => { const k = rowNorm ? v / s : v / max; const pct = Math.round(k * 88); return `<td title="true ${esc(rows[i])} → predicted ${esc(cols[j])}: ${v} (${(k * 100).toFixed(1)}%)" style="background:color-mix(in srgb, var(--s2) ${pct}%, var(--card));color:${pct > 50 ? '#fff' : 'var(--ink-2)'};${i === j ? 'outline:1.5px solid var(--ink);outline-offset:-2px' : ''}">${v ? v : ''}</td>`; }).join('')}</tr>`;
  }).join('')}</tbody></table></div>`;
}

/** Column histogram (HTML) — two overlaid series as side-by-side columns. */
export function histHTML(bins, series, { height = 140 } = {}) {
  const max = Math.max(1, ...series.flatMap(s => s.values.map((v, i) => v / (s.norm || 1))));
  return `<div class="hist" style="height:${height}px">${bins.map((b, i) => `<div class="hcol" title="${esc(b)}">${series.map(s => `<i style="height:${((s.values[i] / (s.norm || 1)) / max) * 100}%;background:${s.color}" title="${esc(s.name)} · bin ${esc(b)}: ${s.values[i]}"></i>`).join('')}<span>${esc(b)}</span></div>`).join('')}</div>`;
}
