// Sounds for the VR base, synthesised so no audio files are needed. Distant things are quieter, duller and, as in life, late.
let ctx = null, noise = null, out = null; const loops = new Map();
export function wakeSound() {
  if (!ctx) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return; ctx = new A(); out = ctx.createDynamicsCompressor(); out.connect(ctx.destination); noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
}
function env(peak, attack, length, at = 0, to = out) { const g = ctx.createGain(), t = ctx.currentTime + at; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + length); g.connect(to); return { g, t }; }
function tone(type, from, to, peak, length, at = 0) { if (!ctx) return; const { g, t } = env(peak, 0.005, length, at), o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + length); o.connect(g); o.start(t); o.stop(t + length); }
function hiss(freq, q, peak, length, at = 0, type = 'bandpass') { if (!ctx) return; const { g, t } = env(peak, 0.01, length, at), s = ctx.createBufferSource(), f = ctx.createBiquadFilter(); s.buffer = noise; s.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q; s.connect(f).connect(g); s.start(t, Math.random()); s.stop(t + length); }
const MAKE = {
  engine(g) { const low = ctx.createBiquadFilter(), beat = ctx.createGain(), lfo = ctx.createOscillator(), depth = ctx.createGain(), parts = []; low.type = 'lowpass'; low.frequency.value = 260; beat.gain.value = 0.7; lfo.frequency.value = 11.5; depth.gain.value = 0.3; lfo.connect(depth).connect(beat.gain); [[34, 'sawtooth', 0.5], [51, 'square', 0.22], [68, 'sawtooth', 0.2]].forEach(([f, type, v]) => { const o = ctx.createOscillator(), k = ctx.createGain(); o.type = type; o.frequency.value = f; k.gain.value = v; o.connect(k).connect(low); parts.push(o); }); const n = ctx.createBufferSource(), k = ctx.createGain(); n.buffer = noise; n.loop = true; k.gain.value = 0.25; n.connect(k).connect(low); parts.push(n, lfo); low.connect(beat).connect(g); return { parts, pitch: v => { parts.slice(0, 3).forEach((o, i) => o.frequency.setTargetAtTime([34, 51, 68][i] * v, ctx.currentTime, 0.2)); lfo.frequency.setTargetAtTime(11.5 * v, ctx.currentTime, 0.2); low.frequency.setTargetAtTime(260 * v, ctx.currentTime, 0.2); } }; },
  rotor(g) { const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), c = ctx.createGain(), lfo = ctx.createOscillator(), d = ctx.createGain(); n.buffer = noise; n.loop = true; f.type = 'lowpass'; f.frequency.value = 420; c.gain.value = 0.45; lfo.type = 'sawtooth'; lfo.frequency.value = 12; d.gain.value = 0.55; lfo.connect(d).connect(c.gain); n.connect(f).connect(c).connect(g); return { parts: [n, lfo], pitch: () => {} }; },
  wind(g) { const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), lfo = ctx.createOscillator(), d = ctx.createGain(); n.buffer = noise; n.loop = true; f.type = 'bandpass'; f.frequency.value = 520; f.Q.value = 0.8; lfo.frequency.value = 0.17; d.gain.value = 260; lfo.connect(d).connect(f.frequency); n.connect(f).connect(g); return { parts: [n, lfo], pitch: () => {} }; },
  siren(g) { const o = ctx.createOscillator(), lfo = ctx.createOscillator(), d = ctx.createGain(); o.type = 'triangle'; o.frequency.value = 620; lfo.frequency.value = 0.33; d.gain.value = 230; lfo.connect(d).connect(o.frequency); o.connect(g); return { parts: [o, lfo], pitch: () => {} }; },
  fire(g) { const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(); n.buffer = noise; n.loop = true; f.type = 'lowpass'; f.frequency.value = 700; n.connect(f).connect(g); return { parts: [n], pitch: () => {} }; },
};
export const sound = {
  tick: () => tone('square', 1500, 900, 0.05, 0.05),
  take: () => { hiss(2600, 3, 0.2, 0.09); tone('triangle', 420, 700, 0.12, 0.12); },
  clunk: () => { hiss(420, 2, 0.5, 0.16); tone('sine', 120, 55, 0.5, 0.22); },
  motor: (s = 1.6) => { tone('sawtooth', 70, 128, 0.06, s); hiss(900, 6, 0.1, s); },
  good: () => { tone('sine', 660, 660, 0.18, 0.25); tone('sine', 990, 990, 0.18, 0.4, 0.13); },
  bad: () => { tone('square', 170, 140, 0.12, 0.3); },
  step: () => hiss(300 + Math.random() * 120, 1.4, 0.12, 0.1),
  zap: d => hiss(3800, 1.2, 0.22 / (1 + d * 0.25), 0.12),
  foam: () => hiss(2300, 0.6, 0.3, 0.3),
  /** Gun or explosion `d` metres away: the sound needs 3 seconds per kilometre. */
  boom(d, size = 1) { const late = d / 343, loud = size * Math.min(1, 26 / (12 + d)); hiss(Math.max(140, 1500 - d * 6), 0.5, loud, 1.3 * size, late, 'lowpass'); tone('sine', 78, 26, loud, 1.1 * size, late); hiss(110, 0.6, loud * 0.4, 3, late + 0.35, 'lowpass'); },
  /** Sets how loud a running sound is (0 stops it) and, for engines, how fast they turn. */
  loop(id, kind, level, pitch = 1) {
    if (!ctx) return; let l = loops.get(id);
    if (!l) { if (level < 0.004) return; const g = ctx.createGain(); g.gain.value = 0; g.connect(out); const m = MAKE[kind](g); m.parts.forEach(p => p.start()); loops.set(id, l = { g, m }); }
    l.g.gain.setTargetAtTime(level, ctx.currentTime, 0.12); l.m.pitch(pitch);
    if (level < 0.004) { loops.delete(id); setTimeout(() => { l.m.parts.forEach(p => p.stop()); l.g.disconnect(); }, 700); }
  },
  silence() { [...loops.keys()].forEach(k => sound.loop(k, '', 0)); },
};
