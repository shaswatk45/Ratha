// Hands-free voice: speech recognition for commands, speech synthesis for narration.
// Gloved technicians and AR users can drive the app without touching the screen.
import { el, icon, esc } from './dom.js';
import { emit } from './state.js';

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const commands = new Set();
let rec = null, hud = null, listening = false, lastHeard = '';

export const voiceSupported = !!SR;
export const ttsSupported = 'speechSynthesis' in window;

/** Register commands: [{ phrases: ['next', 'next step'] | RegExp, run(match, text), label }] */
export function registerVoice(list) {
  list.forEach(c => commands.add(c));
  return () => list.forEach(c => commands.delete(c));
}
export function voiceCommands() { return [...commands]; }

function handle(text) {
  const t = text.toLowerCase().trim().replace(/[.!?]$/, '');
  lastHeard = t;
  const all = [...commands].reverse();  // page-level commands registered later win
  for (const c of all) {
    if (c.re) { const m = t.match(c.re); if (m) { c.run(m, t); flash(`✓ ${c.label || t}`); return true; } }
    else if (c.phrases?.some(p => t === p || t.endsWith(' ' + p) || t.startsWith(p + ' ') || t.includes(p))) { c.run(null, t); flash(`✓ ${c.label || t}`); return true; }
  }
  emit('voice-unmatched', t);
  flash(`? “${t}”`);
  return false;
}

function ensureHud() {
  hud ||= document.body.appendChild(el(`<div class="voicehud hidden"><span class="wave"><i></i><i></i><i></i><i></i></span><span data-t>Listening…</span><button class="btn icon sm ghost" style="color:inherit;border-color:rgba(255,255,255,.2)" data-x>${icon('x', 'sm')}</button></div>`));
  hud.querySelector('[data-x]').onclick = stopVoice;
  return hud;
}
function flash(msg) { const h = ensureHud(); h.querySelector('[data-t]').textContent = msg; }

export function startVoice() {
  if (!SR) return false;
  if (listening) return true;
  rec = new SR();
  rec.continuous = true; rec.interimResults = true; rec.lang = 'en-US';
  rec.onresult = e => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) handle(r[0].transcript); else interim += r[0].transcript;
    }
    if (interim) flash(esc(interim) + '…');
  };
  rec.onend = () => { if (listening) { try { rec.start(); } catch { /* restarting */ } } };
  rec.onerror = e => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') stopVoice(); };
  try { rec.start(); } catch { return false; }
  listening = true;
  ensureHud().classList.remove('hidden');
  flash('Listening… say “help” for commands');
  emit('voice', true);
  return true;
}
export function stopVoice() {
  listening = false;
  try { rec && rec.stop(); } catch { /* noop */ }
  hud && hud.classList.add('hidden');
  emit('voice', false);
}
export function toggleVoice() { return listening ? (stopVoice(), false) : startVoice(); }
export const isListening = () => listening;
export const heard = () => lastHeard;

let ttsOn = JSON.parse(localStorage.getItem('ratha.tts') ?? 'true');
export function setTTS(v) { ttsOn = v; localStorage.setItem('ratha.tts', JSON.stringify(v)); if (!v) speechSynthesis?.cancel(); }
export const ttsEnabled = () => ttsOn;
export function speak(text, { force = false, rate = 1.02 } = {}) {
  if (!ttsSupported || (!ttsOn && !force)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(String(text).replace(/[§·→]/g, ' '));
  u.rate = rate; u.pitch = 0.95;
  const v = speechSynthesis.getVoices().find(v => /en-(GB|IN|US)/.test(v.lang) && /male|daniel|google uk|rishi/i.test(v.name)) || speechSynthesis.getVoices().find(v => v.lang.startsWith('en'));
  if (v) u.voice = v;
  speechSynthesis.speak(u);
}

/** One-shot dictation (free text). Pauses command listening while active. */
export function dictate({ onInterim } = {}) {
  return new Promise((resolve, reject) => {
    if (!SR) return reject(new Error('Speech recognition unavailable'));
    const resume = listening;
    if (listening) stopVoice();
    const r = new SR();
    r.lang = 'en-US'; r.interimResults = true; r.continuous = false;
    let finalText = '';
    r.onresult = e => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) finalText += e.results[i][0].transcript; else interim += e.results[i][0].transcript;
      }
      onInterim && onInterim(finalText + interim);
    };
    r.onerror = e => { reject(new Error(e.error)); if (resume) startVoice(); };
    r.onend = () => { resolve(finalText.trim()); if (resume) startVoice(); };
    try { r.start(); } catch (e) { reject(e); }
  });
}
