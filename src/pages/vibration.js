// §09 Vibration Lab — live spectral analysis of a real sensor (phone accelerometer / microphone)
// or a simulated engine, with a learned-baseline novelty detector.
// Honest labelling: the novelty score is a statistical distance from YOUR recorded baseline;
// the signature hints are rule-of-thumb vibration-analysis heuristics, not a trained classifier.
import { icon, esc, $, $$, fmt } from '../core/dom.js';
import { state, on } from '../core/state.js';
import { api, subscribe } from '../core/net.js';
import { toast } from '../core/ui.js';
import { lineChart } from '../ui/charts.js';
import { FLEET, FAULT_BY_ID } from '../../shared/catalog.js';

// ---------- DSP ----------
function fft(re, im) {   // in-place radix-2
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k], vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr; im[i + k] = ui + vi; re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}
function analyse(x, fs, fmax) {
  const N = x.length, re = new Float64Array(N), im = new Float64Array(N);
  let mu = 0; for (const v of x) mu += v; mu /= N;
  let s2 = 0, s4 = 0, pk = 0;
  for (let i = 0; i < N; i++) { const d = x[i] - mu; s2 += d * d; s4 += d ** 4; pk = Math.max(pk, Math.abs(d)); re[i] = d * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1))); }
  const rms = Math.sqrt(s2 / N), kurt = rms ? s4 / N / rms ** 4 : 0;
  fft(re, im);
  const nb = Math.min(N / 2, Math.floor((fmax / fs) * N)), mag = new Float32Array(nb);
  let best = 1, cen = 0, tot = 0;
  for (let k = 0; k < nb; k++) { mag[k] = (2 * Math.hypot(re[k], im[k])) / (N * 0.5); if (k > 0 && mag[k] > mag[best]) best = k; cen += k * mag[k]; tot += mag[k]; }
  return { mag, df: fs / N, rms, peak: pk, crest: rms ? pk / rms : 0, kurt, fDom: best * (fs / N), centroid: tot ? (cen / tot) * (fs / N) : 0 };
}
const BANDS = 10;
function bands(mag) { const out = new Float32Array(BANDS), w = mag.length / BANDS; for (let b = 0; b < BANDS; b++) { let e = 0; for (let k = Math.floor(b * w); k < Math.floor((b + 1) * w); k++) e += mag[k] * mag[k]; out[b] = Math.log10(e + 1e-9); } return out; }

// ---------- simulated engine ----------
const SIM_FAULTS = [
  { id: 'NOM', label: 'Healthy' },
  { id: 'BRG', label: 'Main bearing wear' },
  { id: 'TURBO', label: 'Turbo rotor imbalance' },
  { id: 'INJ', label: 'Injector misfire' },
  { id: 'SUSP', label: 'Loose mount / suspension' },
];
function simulate(n, fs, t0, rpm, fault, sev) {
  const f1 = rpm / 60, out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = t0 + i / fs;
    let v = 0.35 * Math.sin(2 * Math.PI * f1 * t) + 0.5 * Math.sin(2 * Math.PI * 4 * f1 * t + 0.3) + 0.18 * Math.sin(2 * Math.PI * 8 * f1 * t + 1.1);   // 1×, firing (4×, V8 4-stroke), 8×
    v += (Math.random() - 0.5) * 0.25;
    if (fault === 'BRG') { const tau = t % (1 / (3.1 * f1)); v += sev * 5 * Math.exp(-tau * 1400) * Math.sin(2 * Math.PI * 610 * tau); }   // outer-race impacts (BPFO ≈ 3.1×) ringing a 610 Hz structural resonance
    if (fault === 'TURBO') v += sev * 0.9 * Math.sin(2 * Math.PI * 13.5 * f1 * t);                                                                                    // turbo synchronous whine
    if (fault === 'INJ') v += sev * 0.9 * Math.sin(2 * Math.PI * 0.5 * f1 * t) + sev * 0.4 * Math.sin(2 * Math.PI * 1.5 * f1 * t);                                    // half-orders = one cylinder misfiring
    if (fault === 'SUSP') v += sev * 0.5 * Math.sign(Math.sin(2 * Math.PI * f1 * t)) * (Math.random() < 0.3 ? 1 : 0.4);                                               // rattling, broadband harmonics
    out[i] = v;
  }
  return out;
}

export async function mount(page) {
  let src = 'sim', fs = 2048, N = 1024, fmax = 1000, ring = new Float32Array(0), filled = 0;
  let rpm = 1800, simFault = 'NOM', sev = 0.6, simT = 0, mic = null, lastPhone = 0, phoneName = '', paused = false;
  let base = null, learning = null, scoreHist = [], lastA = null, tick = 0, interval = 0, raf = 0, hover = null;
  const wfRows = 140;

  page.innerHTML = `
  <div class="row wrap" style="margin-bottom:14px;gap:10px">
    <div class="seg" data-src><button data-s="phone">${icon('smartphone', 'sm')}Phone accelerometer</button><button data-s="mic">${icon('mic', 'sm')}Microphone</button><button data-s="sim" class="on">${icon('cpu', 'sm')}Simulated engine</button></div>
    <span class="mono dim" style="font-size:12px" data-srcinfo></span><span class="sp"></span>
    <button class="btn sm" data-pause>${icon('pause', 'sm')}Pause</button>
  </div>
  <div class="vib">
    <div class="col" style="gap:16px">
      <section class="plate" data-simbox><div class="plate-h"><h3>${icon('sliders-horizontal', 'sm')}Simulated powerpack</h3><span class="fig">SYNTHETIC SIGNAL · 2048 Hz</span></div><div class="plate-b">
        <div class="slider-row"><span>Engine speed</span><input type="range" min="700" max="2600" step="50" value="${rpm}" data-rpm><output class="mono">${rpm} rpm</output></div>
        <div class="slider-row"><span>Fault severity</span><input type="range" min="0" max="1" step="0.05" value="${sev}" data-sev><output class="mono">${Math.round(sev * 100)}%</output></div>
        <div class="seg" data-fault style="margin-top:8px;flex-wrap:wrap">${SIM_FAULTS.map(f => `<button data-f="${f.id}" class="${f.id === simFault ? 'on' : ''}">${esc(f.label)}</button>`).join('')}</div>
      </div></section>
      <section class="plate"><div class="plate-h"><h3>${icon('activity', 'sm')}Time waveform</h3><span class="fig" data-wfcap></span></div><div class="plate-b"><canvas data-wave style="width:100%;height:110px;display:block"></canvas></div></section>
      <section class="plate"><div class="plate-h"><h3>${icon('audio-waveform', 'sm')}Spectrum</h3><span class="tools"><span class="legend-inline"><span><i style="background:var(--s1)"></i>Live</span><span data-baseleg class="hidden"><i style="background:var(--s3)"></i>Baseline</span></span></span></div>
        <div class="plate-b" style="position:relative"><canvas data-spec style="width:100%;height:230px;display:block;cursor:crosshair"></canvas><div class="chart-tip hidden" data-tip></div></div></section>
      <section class="plate"><div class="plate-h"><h3>${icon('layers', 'sm')}Waterfall spectrogram</h3><span class="fig">TIME ↓ · FREQUENCY →</span></div><div class="plate-b"><canvas class="wf" data-wf></canvas><div class="row" style="justify-content:space-between;margin-top:4px"><span class="mono dim" style="font-size:10.5px">0 Hz</span><span class="legend-inline"><span><i style="background:linear-gradient(90deg,var(--paper-2),var(--s1))"></i>Amplitude (log)</span></span><span class="mono dim" style="font-size:10.5px" data-fmaxlab></span></div></div></section>
    </div>
    <div class="col" style="gap:16px">
      <section class="plate"><div class="plate-h"><h3>${icon('gauge', 'sm')}Condition indicators</h3></div><div class="plate-b"><dl class="kv" data-ind></dl></div></section>
      <section class="plate"><div class="plate-h"><h3>${icon('brain', 'sm')}Novelty detector</h3><span class="fig">LEARNED BASELINE</span></div><div class="plate-b col" style="gap:10px">
        <div class="row" style="gap:12px;align-items:center"><div class="scorebig" style="font-size:52px" data-score>—</div><div class="col" style="gap:4px"><span class="tag" data-state>NO BASELINE</span><span class="mono dim" style="font-size:11px" data-bstat></span></div></div>
        <div data-hist></div>
        <div class="row wrap" style="gap:6px"><button class="btn sm primary" data-learn>${icon('graduation-cap', 'sm')}Learn baseline (8 s)</button><button class="btn sm ghost" data-clear>${icon('trash-2', 'sm')}Clear</button></div>
        <p class="mono dim" style="font-size:11px;margin:0">Score = RMS z-distance of ${BANDS} band log-energies + kurtosis + crest factor from the baseline you recorded on a healthy machine. Alarm ≥ 3.</p>
      </div></section>
      <section class="plate"><div class="plate-h"><h3>${icon('sliders', 'sm')}Band energy</h3><span class="fig">Z VS BASELINE</span></div><div class="plate-b" data-bands></div></section>
      <section class="plate"><div class="plate-h"><h3>${icon('stethoscope', 'sm')}Signature hints</h3><span class="fig">RULE-BASED</span></div><div class="plate-b col" style="gap:8px"><div data-hints></div>
        <div class="row wrap" style="gap:6px"><select class="input" data-veh style="flex:1;min-width:140px"><option value="">Attach to vehicle…</option>${FLEET.map(v => `<option value="${v.id}">${esc(v.name)}</option>`).join('')}</select><button class="btn sm accent" data-wo>${icon('clipboard-plus', 'sm')}Raise WO</button></div></div></section>
    </div>
  </div>`;
  if (innerWidth < 1100) $('.vib', page).style.gridTemplateColumns = 'minmax(0,1fr)';
  const cv = { wave: $('[data-wave]', page), spec: $('[data-spec]', page), wf: $('[data-wf]', page) };
  const hist = lineChart($('[data-hist]', page), { series: [{ name: 'Novelty score', color: '--s1', data: [] }], height: 120, yMin: 0, thresholds: [{ y: 3, label: 'Alarm', kind: 'crit' }], xFmt: v => `${Math.round(v)}s`, yFmt: v => v.toFixed(1), tipX: v => `t = ${v.toFixed(1)} s`, tipY: v => v.toFixed(2), legend: false });
  const cssv = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

  function configure(newSrc) {
    src = newSrc; ring = new Float32Array(0); filled = 0; base = null; learning = null; scoreHist = []; lastA = null;
    $$('[data-src] button', page).forEach(b => b.classList.toggle('on', b.dataset.s === src));
    $('[data-simbox]', page).style.display = src === 'sim' ? '' : 'none';
    mic?.stop(); mic = null;
    if (src === 'sim') { fs = 2048; N = 1024; fmax = 1000; }
    if (src === 'phone') { fs = 60; N = 256; fmax = 30; subscribe('motion', true); }
    else subscribe('motion', false);
    if (src === 'mic') startMic();
    ring = new Float32Array(N);
    cv.wf.width = Math.min(512, Math.floor((fmax / fs) * N)); cv.wf.height = wfRows;
    $('[data-fmaxlab]', page).textContent = `${fmax} Hz`;
    updateBaselineUI(); hist.update({ series: [{ name: 'Novelty score', color: '--s1', data: [] }] });
  }
  async function startMic() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const ac = new AudioContext(), node = ac.createMediaStreamSource(stream), an = ac.createAnalyser();
      an.fftSize = 4096; node.connect(an);
      fs = ac.sampleRate; N = 4096; fmax = 4000; ring = new Float32Array(N);
      cv.wf.width = Math.min(512, Math.floor((fmax / fs) * N)); $('[data-fmaxlab]', page).textContent = `${fmax} Hz`;
      const buf = new Float32Array(N);
      mic = { pull: () => { an.getFloatTimeDomainData(buf); ring.set(buf); filled = N; }, stop: () => { stream.getTracks().forEach(t => t.stop()); ac.close(); } };
    } catch (e) { toast({ title: 'Microphone unavailable', body: esc(e.message), level: 'warning' }); configure('sim'); }
  }
  const push = arr => { const n = arr.length; if (n >= ring.length) ring.set(arr.slice(n - ring.length)); else { ring.copyWithin(0, n); ring.set(arr, ring.length - n); } filled = Math.min(ring.length, filled + n); };
  const offM = on('motion', m => {
    if (src !== 'phone' || paused) return;
    if (m.rate > 5 && Math.abs(m.rate - fs) > 3) { fs = m.rate; fmax = Math.floor(fs / 2); cv.wf.width = Math.min(512, N / 2); $('[data-fmaxlab]', page).textContent = `${fmax} Hz`; }
    lastPhone = Date.now(); phoneName = m.name; push(Float32Array.from(m.samples));
  });

  // ---------- update loop (~8 Hz) ----------
  function step() {
    if (paused) return;
    if (src === 'sim') { const n = Math.round(fs / 8); push(simulate(n, fs, simT, rpm, simFault, sev)); simT += n / fs; }
    if (src === 'mic' && mic) mic.pull();
    const info = $('[data-srcinfo]', page);
    if (src === 'phone') info.textContent = Date.now() - lastPhone < 2000 ? `streaming from ${phoneName || 'phone'} · ${Math.round(fs)} Hz · Δf ${(fs / N).toFixed(2)} Hz` : 'waiting for a phone — open the Sensor Node on the phone (QR in the top bar → #/sensor)';
    else info.textContent = `${src === 'mic' ? 'microphone' : 'simulator'} · ${Math.round(fs)} Hz · N ${N} · Δf ${(fs / N).toFixed(2)} Hz`;
    if (filled < ring.length * 0.9) return;
    const a = analyse(ring, fs, fmax); a.bands = bands(a.mag); lastA = a; tick++;
    // baseline learning / scoring
    if (learning) {
      learning.rows.push([...a.bands, a.kurt, a.crest]);
      if (Date.now() >= learning.until) {
        const rows = learning.rows, d = rows[0].length;
        const mean = Array.from({ length: d }, (_, j) => rows.reduce((s, r) => s + r[j], 0) / rows.length);
        const sd = mean.map((m, j) => Math.max(j < BANDS ? 0.08 : 0.15, Math.sqrt(rows.reduce((s, r) => s + (r[j] - m) ** 2, 0) / rows.length)));
        const spec = new Float32Array(a.mag.length);
        learning.specs.forEach(sp => sp.forEach((v, k) => (spec[k] += v / learning.specs.length)));
        base = { mean, sd, n: rows.length, spec, src }; learning = null; scoreHist = []; t0 = performance.now();
        toast({ title: 'Baseline learned', body: `${base.n} frames. Novelty scoring is live.`, level: 'ok' });
      } else learning.specs.push(a.mag.slice());
    }
    if (base && base.spec.length === a.mag.length) {
      const v = [...a.bands, a.kurt, a.crest];
      a.z = v.map((x, j) => (x - base.mean[j]) / base.sd[j]);
      a.score = Math.sqrt(a.z.reduce((s, z) => s + z * z, 0) / a.z.length);
      scoreHist.push([(performance.now() - t0) / 1000, a.score]); if (scoreHist.length > 240) scoreHist.shift();
      if (tick % 2 === 0) hist.update({ series: [{ name: 'Novelty score', color: '--s1', data: scoreHist }] });
    }
    paintPanels(a); paintWaterfall(a);
  }
  let t0 = performance.now();

  function updateBaselineUI() {
    $('[data-baseleg]', page).classList.toggle('hidden', !base);
    const st = $('[data-state]', page);
    if (learning) { st.className = 'tag caution'; st.textContent = 'LEARNING…'; }
    else if (!base) { st.className = 'tag'; st.textContent = 'NO BASELINE'; $('[data-score]', page).textContent = '—'; $('[data-bstat]', page).textContent = 'Run the machine healthy, then learn.'; }
  }

  function paintPanels(a) {
    $('[data-baseleg]', page).classList.toggle('hidden', !base);
    const ind = [['RMS', a.rms.toFixed(3), src === 'mic' ? 'FS' : src === 'phone' ? 'm/s²' : 'g'], ['Peak', a.peak.toFixed(3), ''], ['Crest factor', a.crest.toFixed(2), a.crest > 4.5 ? '↑ impulsive' : ''], ['Kurtosis', a.kurt.toFixed(2), a.kurt > 4 ? '↑ impulsive' : '≈ 3 Gaussian'], ['Dominant', `${a.fDom.toFixed(1)} Hz`, src === 'sim' ? `${(a.fDom / (rpm / 60)).toFixed(2)}× order` : ''], ['Centroid', `${a.centroid.toFixed(1)} Hz`, '']];
    $('[data-ind]', page).innerHTML = ind.map(([k, v, s]) => `<dt>${k}</dt><dd><span class="mono">${v}</span> <span class="dim" style="font-size:12px">${s}</span></dd>`).join('');
    if (base && a.score != null) {
      $('[data-score]', page).textContent = a.score.toFixed(1);
      const st = $('[data-state]', page), alarm = a.score >= 3, warn = a.score >= 2;
      st.className = `tag ${alarm ? 'nmc' : warn ? 'caution' : 'ok'}`; st.textContent = alarm ? 'ANOMALY' : warn ? 'WATCH' : 'NORMAL';
      $('[data-bstat]', page).textContent = `baseline: ${base.n} frames · ${base.src}`;
    } else updateBaselineUI();
    const bw = fmax / BANDS;
    $('[data-bands]', page).innerHTML = Array.from({ length: BANDS }, (_, b) => {
      const z = a.z?.[b];
      const w = z != null ? Math.min(100, Math.abs(z) * 20) : Math.max(0, Math.min(100, (a.bands[b] + 6) * 12));
      const col = z == null ? 'var(--s2)' : Math.abs(z) >= 3 ? 'var(--red)' : Math.abs(z) >= 2 ? 'var(--amber)' : 'var(--s2)';
      return `<div class="band-row"><span class="mono" style="font-size:11.5px">${Math.round(b * bw)}–${Math.round((b + 1) * bw)} Hz</span><div class="b"><i style="width:${w}%;background:${col}"></i></div><span class="mono" style="font-size:11.5px;text-align:right">${z != null ? (z >= 0 ? '+' : '') + z.toFixed(1) + 'σ' : a.bands[b].toFixed(1)}</span></div>`;
    }).join('');
    // heuristic hints
    const H = [], f1 = rpm / 60;
    if (a.kurt > 4 || a.crest > 4.5) H.push(['BRG', `Impulsive content (kurtosis ${a.kurt.toFixed(1)}, crest ${a.crest.toFixed(1)}) — typical of rolling-element / bearing or gear-tooth defects.`]);
    if (src === 'sim') {
      const amp = f => { const k = Math.round(f / a.df); return k > 0 && k < a.mag.length ? Math.max(a.mag[k - 1], a.mag[k], a.mag[k + 1] || 0) : 0; };
      if (amp(0.5 * f1) > 0.25) H.push(['INJ', `Half-order component at ${(0.5 * f1).toFixed(1)} Hz — one cylinder firing irregularly (misfire).`]);
      if (amp(13.5 * f1) > 0.25) H.push(['TURBO', `Strong synchronous tone at ${(13.5 * f1).toFixed(0)} Hz (turbo speed ratio) — rotor imbalance / blade damage.`]);
      if (amp(2 * f1) + amp(3 * f1) > 0.35) H.push(['SUSP', 'Raised 2×/3× harmonics with broadband rattle — mechanical looseness / worn mounts.']);
    } else if (a.fDom > 0) H.push(['', `Dominant tone ${a.fDom.toFixed(1)} Hz (${(a.fDom * 60).toFixed(0)} cpm). Compare with shaft speed to name the order.`]);
    if (base && a.score >= 3) H.unshift(['', `Novelty alarm: band(s) ${a.z.slice(0, BANDS).map((z, b) => (Math.abs(z) >= 3 ? `${Math.round(b * bw)}–${Math.round((b + 1) * bw)} Hz` : null)).filter(Boolean).join(', ') || 'kurtosis/crest'} deviate ≥ 3σ from baseline.`]);
    $('[data-hints]', page).innerHTML = H.length ? H.map(([f, t]) => `<div class="callout ${f ? 'caution' : 'note'}" style="margin:0"><div class="ct">${icon(f ? 'triangle-alert' : 'info', 'sm')}${f ? esc(FAULT_BY_ID[f]?.name || f) : 'Observation'}</div><p>${esc(t)}</p></div>`).join('') : '<p class="dim" style="margin:0;font-size:13px">No characteristic fault signature.</p>';
    lastA.hints = H;
  }

  function paintWaterfall(a) {
    const c = cv.wf, g = c.getContext('2d'), W = c.width;
    g.drawImage(c, 0, 0, W, wfRows - 1, 0, 1, W, wfRows - 1);
    const row = g.createImageData(W, 1), lo = hexRGB(cssv('--paper-2') || '#E4DCC6'), hi = hexRGB(cssv('--s1') || '#4D5A2B');
    for (let x = 0; x < W; x++) {
      const k = Math.floor((x / W) * a.mag.length), db = 20 * Math.log10(a.mag[k] + 1e-6), t = Math.max(0, Math.min(1, (db + 60) / 60));
      row.data.set([lo[0] + (hi[0] - lo[0]) * t, lo[1] + (hi[1] - lo[1]) * t, lo[2] + (hi[2] - lo[2]) * t, 255], x * 4);
    }
    g.putImageData(row, 0, 0);
  }
  const hexRGB = h => { h = h.replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join(''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) || 0); };

  // ---------- canvases at display rate ----------
  function draw() {
    raf = requestAnimationFrame(draw);
    const a = lastA, dpr = devicePixelRatio;
    const ink3 = cssv('--ink-3'), rule = cssv('--rule-2'), s1 = cssv('--s1'), s3 = cssv('--s3');
    // waveform
    { const c = cv.wave, W = (c.width = c.clientWidth * dpr), H = (c.height = c.clientHeight * dpr), g = c.getContext('2d');
      const n = Math.min(ring.length, src === 'phone' ? ring.length : Math.round(fs * 0.12)), off = ring.length - n;
      let m = 1e-6; for (let i = off; i < ring.length; i++) m = Math.max(m, Math.abs(ring[i]));
      g.strokeStyle = rule; g.lineWidth = dpr; g.beginPath(); g.moveTo(0, H / 2); g.lineTo(W, H / 2); g.stroke();
      g.strokeStyle = s1; g.lineWidth = 1.5 * dpr; g.beginPath();
      for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * W, y = H / 2 - (ring[off + i] / m) * (H / 2 - 4); i ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke();
      $('[data-wfcap]', page).textContent = `LAST ${(n / fs * 1000).toFixed(0)} MS · ±${m.toFixed(2)}`; }
    // spectrum
    { const c = cv.spec, W = (c.width = c.clientWidth * dpr), H = (c.height = c.clientHeight * dpr), g = c.getContext('2d');
      const ml = 44 * dpr, mb = 24 * dpr, mt = 8 * dpr, mr = 10 * dpr, pw = W - ml - mr, ph = H - mt - mb;
      const yMin = -60, yMax = 10, X = f => ml + (f / fmax) * pw, Y = db => mt + ph - ((Math.max(yMin, Math.min(yMax, db)) - yMin) / (yMax - yMin)) * ph;
      g.font = `${10.5 * dpr}px "IBM Plex Mono"`; g.fillStyle = ink3; g.strokeStyle = rule; g.lineWidth = dpr;
      for (let db = yMin; db <= yMax; db += 10) { g.beginPath(); g.moveTo(ml, Y(db)); g.lineTo(W - mr, Y(db)); g.stroke(); g.textAlign = 'right'; g.fillText(`${db}`, ml - 6 * dpr, Y(db) + 4 * dpr); }
      for (let i = 0; i <= 5; i++) { const f = (fmax / 5) * i; g.textAlign = i === 0 ? 'left' : i === 5 ? 'right' : 'center'; g.fillText(`${Math.round(f)} Hz`, X(f), H - 6 * dpr); }
      g.save(); g.translate(11 * dpr, mt + ph / 2); g.rotate(-Math.PI / 2); g.textAlign = 'center'; g.fillText('dB', 0, 0); g.restore();
      const line = (mag, col, dash) => { if (!mag) return; g.strokeStyle = col; g.lineWidth = 2 * dpr; g.setLineDash(dash ? [5 * dpr, 4 * dpr] : []); g.beginPath(); for (let k = 0; k < mag.length; k++) { const x = X(k * (fmax / mag.length)), y = Y(20 * Math.log10(mag[k] + 1e-6)); k ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); g.setLineDash([]); };
      if ((base && a && base.spec.length === a.mag.length)) line(base.spec, s3, true);
      if (a) line(a.mag, s1, false);
      if (src === 'sim') { g.fillStyle = ink3; [1, 4, 8].forEach(o => { const f = o * rpm / 60; if (f < fmax) { g.fillRect(X(f) - 0.5 * dpr, mt, dpr, 6 * dpr); g.textAlign = 'center'; g.fillText(`${o}×`, X(f), mt + 16 * dpr); } }); }
      if (hover && a) { const f = Math.max(0, Math.min(fmax, ((hover.x * dpr - ml) / pw) * fmax)), k = Math.min(a.mag.length - 1, Math.round(f / (fmax / a.mag.length))); g.strokeStyle = cssv('--ink-2'); g.lineWidth = dpr; g.beginPath(); g.moveTo(X(f), mt); g.lineTo(X(f), mt + ph); g.stroke();
        const tip = $('[data-tip]', page); tip.classList.remove('hidden'); tip.style.left = `${Math.min(hover.x + 12, c.clientWidth - 150)}px`; tip.style.top = '12px';
        tip.innerHTML = `<b>${(k * (fmax / a.mag.length)).toFixed(1)} Hz</b><div>Live ${(20 * Math.log10(a.mag[k] + 1e-6)).toFixed(1)} dB</div>${(base && base.spec.length === a.mag.length) ? `<div>Baseline ${(20 * Math.log10(base.spec[k] + 1e-6)).toFixed(1)} dB</div>` : ''}`; }
    }
  }
  cv.spec.addEventListener('pointermove', e => { const r = cv.spec.getBoundingClientRect(); hover = { x: e.clientX - r.left }; });
  cv.spec.addEventListener('pointerleave', () => { hover = null; $('[data-tip]', page).classList.add('hidden'); });

  // ---------- events ----------
  $('[data-src]', page).onclick = e => { const b = e.target.closest('button'); if (b && b.dataset.s !== src) configure(b.dataset.s); };
  $('[data-fault]', page).onclick = e => { const b = e.target.closest('button'); if (!b) return; simFault = b.dataset.f; $$('[data-fault] button', page).forEach(x => x.classList.toggle('on', x === b)); };
  $('[data-rpm]', page).oninput = e => { rpm = +e.target.value; e.target.nextElementSibling.textContent = `${rpm} rpm`; };
  $('[data-sev]', page).oninput = e => { sev = +e.target.value; e.target.nextElementSibling.textContent = `${Math.round(sev * 100)}%`; };
  $('[data-pause]', page).onclick = e => { paused = !paused; e.currentTarget.innerHTML = paused ? `${icon('play', 'sm')}Resume` : `${icon('pause', 'sm')}Pause`; };
  $('[data-learn]', page).onclick = () => { if (filled < ring.length * 0.9) return toast({ title: 'No signal yet', body: 'Wait for the buffer to fill.', level: 'caution' }); base = null; learning = { until: Date.now() + 8000, rows: [], specs: [] }; updateBaselineUI(); };
  $('[data-clear]', page).onclick = () => { base = null; learning = null; scoreHist = []; hist.update({ series: [{ name: 'Novelty score', color: '--s1', data: [] }] }); updateBaselineUI(); };
  $('[data-wo]', page).onclick = async () => {
    const vid = $('[data-veh]', page).value; if (!vid) return toast({ title: 'Choose a vehicle first', level: 'caution' });
    const h = (lastA?.hints || []).find(x => x[0]), v = FLEET.find(x => x.id === vid);
    const fault = h?.[0] || null;
    await api.post('/api/workorders', { vehicle: vid, name: v.name, fault, proc: fault ? FAULT_BY_ID[fault].proc : null, priority: lastA?.score >= 3 ? 'P2 priority' : 'P3 routine', source: 'Vibration Lab', confidence: null, note: `Novelty ${lastA?.score?.toFixed(1) ?? '—'} · kurtosis ${lastA?.kurt.toFixed(2)} · dominant ${lastA?.fDom.toFixed(1)} Hz` });
    toast({ title: 'Work order raised', body: `${esc(v.name)} · ${fault ? esc(FAULT_BY_ID[fault].name) : 'vibration investigation'}`, level: 'ok' });
  };

  configure(state.presence?.some(p => p.page === 'sensor') ? 'phone' : 'sim');
  interval = setInterval(step, 125); draw();
  return () => { clearInterval(interval); cancelAnimationFrame(raf); offM(); mic?.stop(); subscribe('motion', false); hist.destroy(); };
}
