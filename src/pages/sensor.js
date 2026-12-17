// Phone Sensor Node — streams the phone's accelerometer to the Vibration Lab over WebSocket.
import { icon, esc, $ } from '../core/dom.js';
import { state, on } from '../core/state.js';
import { send } from '../core/net.js';
import { toast } from '../core/ui.js';

export async function mount(page) {
  let running = false, buf = [], sent = 0, last = 0, rateEst = 0, times = [], lock = null, timer = 0, raf = 0;
  const hist = new Float32Array(240);
  let hp = [0, 0, 0], prev = [0, 0, 0];   // high-pass filter state (removes gravity)

  page.innerHTML = `<div class="sensor-page" style="max-width:560px;margin:0 auto">
    <div class="shead" style="margin:0"><span class="n">XR-3</span><h2>Phone sensor node</h2><span class="rule"></span></div>
    <div class="callout note"><div class="ct">${icon('info', 'sm')}How to use</div><p>Press <b>Start</b>, then lay the phone flat on the running machine (a vehicle engine deck in the field — for the demo, a washing machine, desk fan or laptop works). The laptop's <b>Vibration Lab</b> shows the live spectrum and checks it against a learned baseline.</p></div>
    <section class="plate"><div class="plate-b col" style="align-items:center;gap:14px">
      <div class="meter-ring" data-ring>0.00</div>
      <div class="fig-cap" style="text-align:center">RMS acceleration · m/s² (gravity removed)</div>
      <canvas data-wave style="width:100%;height:90px;display:block;background:var(--paper-2)"></canvas>
      <div class="row wrap" style="gap:16px;justify-content:center"><span class="mono" data-rate>— Hz</span><span class="mono" data-sent>0 packets</span><span class="tag" data-link>${state.connected ? 'LINKED' : 'OFFLINE'}</span></div>
    </div></section>
    <button class="btn accent bigbtn" data-go>${icon('play')}Start streaming</button>
    <p class="mono dim" style="font-size:11px;text-align:center;margin:0">Device: ${esc(navigator.userAgent.split(')')[0].split('(')[1] || 'unknown')}</p>
  </div>`;
  const ring = $('[data-ring]', page), wave = $('[data-wave]', page), wctx = wave.getContext('2d');

  function onMotion(e) {
    const a = e.acceleration?.x != null ? e.acceleration : e.accelerationIncludingGravity;
    if (!a || a.x == null) return;
    const now = performance.now();
    times.push(now); if (times.length > 60) times.shift();
    const v = [a.x, a.y, a.z];
    // first-order high-pass (≈0.5 Hz) so the gravity vector / slow tilt does not dominate
    for (let i = 0; i < 3; i++) { hp[i] = 0.95 * (hp[i] + v[i] - prev[i]); prev[i] = v[i]; }
    const m = Math.hypot(hp[0], hp[1], hp[2]);
    buf.push(+m.toFixed(4));
    hist.copyWithin(0, 1); hist[hist.length - 1] = m;
  }
  function flush() {
    if (times.length > 5) rateEst = (times.length - 1) / ((times[times.length - 1] - times[0]) / 1000);
    if (!buf.length) return;
    send({ type: 'motion', rate: Math.round(rateEst), samples: buf, t: Date.now() });
    buf = []; sent++;
    $('[data-sent]', page).textContent = `${sent} packets`;
    $('[data-rate]', page).textContent = `${Math.round(rateEst)} Hz`;
  }
  function draw() {
    raf = requestAnimationFrame(draw);
    const W = (wave.width = wave.clientWidth * devicePixelRatio), H = (wave.height = wave.clientHeight * devicePixelRatio);
    const cs = getComputedStyle(document.documentElement);
    let rms = 0; for (let i = hist.length - 60; i < hist.length; i++) rms += hist[i] * hist[i]; rms = Math.sqrt(rms / 60);
    ring.textContent = rms.toFixed(2);
    ring.style.borderColor = rms > 2 ? cs.getPropertyValue('--red') : rms > 0.6 ? cs.getPropertyValue('--amber') : cs.getPropertyValue('--olive');
    const max = Math.max(1, ...hist);
    wctx.clearRect(0, 0, W, H); wctx.lineWidth = 2 * devicePixelRatio; wctx.strokeStyle = cs.getPropertyValue('--s1'); wctx.beginPath();
    hist.forEach((v, i) => { const x = (i / (hist.length - 1)) * W, y = H - (v / max) * (H - 6) - 3; i ? wctx.lineTo(x, y) : wctx.moveTo(x, y); });
    wctx.stroke();
  }
  async function start() {
    if (typeof DeviceMotionEvent === 'undefined') return toast({ title: 'No motion sensor', body: 'This browser does not expose DeviceMotion.', level: 'warning' });
    if (typeof DeviceMotionEvent.requestPermission === 'function') { const r = await DeviceMotionEvent.requestPermission().catch(() => 'denied'); if (r !== 'granted') return; }
    if (!window.isSecureContext) toast({ title: 'HTTPS needed', body: 'Motion sensors need the https:// phone link (scan the QR on the laptop).', level: 'warning' });
    addEventListener('devicemotion', onMotion);
    timer = setInterval(flush, 250);
    try { lock = await navigator.wakeLock?.request('screen'); } catch { /* optional */ }
    running = true; render();
    setTimeout(() => { if (!times.length) toast({ title: 'No sensor data yet', body: 'Is this a phone? Desktop browsers usually have no accelerometer.', level: 'caution' }); }, 2500);
  }
  function stop() { removeEventListener('devicemotion', onMotion); clearInterval(timer); lock?.release?.(); lock = null; running = false; render(); }
  function render() { const b = $('[data-go]', page); b.className = `btn bigbtn ${running ? 'dark' : 'accent'}`; b.innerHTML = running ? `${icon('square')}Stop` : `${icon('play')}Start streaming`; }
  $('[data-go]', page).onclick = () => (running ? stop() : start());
  const offC = on('connection', c => { $('[data-link]', page).textContent = c ? 'LINKED' : 'OFFLINE'; });
  draw();
  return () => { stop(); cancelAnimationFrame(raf); offC(); };
}
