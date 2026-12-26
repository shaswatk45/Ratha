// DOM + formatting helpers.
import { icons } from 'lucide';

const pascal = s => s.replace(/(^|-)([a-z0-9])/g, (_, __, c) => c.toUpperCase());
const iconCache = new Map();

/** Inline SVG string for a lucide icon (kebab-case name). */
export function icon(name, cls = '') {
  const key = name + '|' + cls;
  if (iconCache.has(key)) return iconCache.get(key);
  const node = icons[pascal(name)] || icons.Circle;
  const inner = node.map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${v}"`).join(' ')}/>`).join('');
  const svg = `<svg class="ic ${cls}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
  iconCache.set(key, svg);
  return svg;
}

/** Create an element from an HTML string (single root). */
export function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Delegate events: on(root, 'click', '[data-x]', (e, target) => …) */
export function on(root, type, sel, fn) {
  const h = e => { const t = e.target.closest(sel); if (t && root.contains(t)) fn(e, t); };
  root.addEventListener(type, h);
  return () => root.removeEventListener(type, h);
}

export const fmt = {
  n: (v, dp = 0) => (v == null || Number.isNaN(v) ? '—' : Number(v).toFixed(dp)),
  pct: (v, dp = 0) => (v == null ? '—' : (v * 100).toFixed(dp) + '%'),
  h: v => (v == null ? '—' : v >= 299 ? '> 300 h' : Math.round(v) + ' h'),
  time: ts => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
  ago: ts => { const s = Math.round((Date.now() - ts) / 1000); return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.floor(s / 60)}m ago` : `${Math.floor(s / 3600)}h ago`; },
  zulu: d => d.toISOString().slice(11, 19) + 'Z',
};

export function healthColor(h) {
  if (h == null) return 'var(--ink-3)';
  return h >= 0.75 ? 'var(--ok)' : h >= 0.45 ? 'var(--amber)' : 'var(--red)';
}
/** The same colour for a 2D canvas, which does not take numbers. */
export const healthCss = h => '#' + healthHex(h).toString(16).padStart(6, '0');
export function healthHex(h, dark = false) {
  if (h >= 0.75) return dark ? 0x7db662 : 0x3f7d3a;
  if (h >= 0.45) return 0xd99a1e;
  return 0xb8352a;
}

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const sleep = ms => new Promise(r => setTimeout(r, ms));
/** Also with Chrome's "Desktop site" switched on (the window then counts as 980 px wide) and with a remote that reports as a mouse. */
export const isPhone = () => (matchMedia('(pointer: coarse)').matches || /Android|iPhone/.test(navigator.userAgent)) && (Math.min(innerWidth, innerHeight) < 820 || Math.min(screen.width, screen.height) < 600);
export function debounce(fn, ms = 200) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
