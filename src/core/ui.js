// Toasts, modals, confirm.
import { el, icon, esc } from './dom.js';

let toastRoot;
const LVL_ICON = { info: 'info', caution: 'triangle-alert', warning: 'octagon-alert', critical: 'siren', signal: 'radio', ok: 'circle-check' };

export function toast({ title, body = '', level = 'info', timeout = 6000, action = null }) {
  toastRoot ||= document.body.appendChild(el('<div class="toasts"></div>'));
  const t = el(`<div class="toast ${level}">
    <span style="color:${level === 'caution' ? 'var(--amber)' : level === 'warning' || level === 'critical' ? 'var(--red)' : level === 'signal' ? 'var(--signal)' : 'var(--olive)'}">${icon(LVL_ICON[level] || 'info')}</span>
    <div><div class="tt">${esc(title)}</div><div class="tb">${body}</div>${action ? `<button class="btn sm accent" style="margin-top:8px" data-act>${esc(action.label)}</button>` : ''}</div>
    <button class="btn icon sm ghost" data-x aria-label="Dismiss">${icon('x', 'sm')}</button></div>`);
  const close = () => { t.classList.add('out'); setTimeout(() => t.remove(), 260); };
  t.querySelector('[data-x]').onclick = close;
  if (action) t.querySelector('[data-act]').onclick = () => { action.run(); close(); };
  toastRoot.appendChild(t);
  while (toastRoot.children.length > 5) toastRoot.firstElementChild.remove();
  if (timeout) setTimeout(close, timeout);
  return close;
}

export function modal({ title, body, actions = [], wide = false, onClose }) {
  const s = el(`<div class="scrim"><div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">
    <div class="modal-h"><h3>${esc(title)}</h3><span class="sp"></span><button class="btn icon sm ghost" data-x aria-label="Close">${icon('x', 'sm')}</button></div>
    <div class="modal-b"></div>${actions.length ? '<div class="modal-f"></div>' : ''}</div></div>`);
  const b = s.querySelector('.modal-b');
  if (typeof body === 'string') b.innerHTML = body; else if (body) b.appendChild(body);
  const close = v => { s.remove(); document.removeEventListener('keydown', key); onClose && onClose(v); };
  const key = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', key);
  s.addEventListener('mousedown', e => { if (e.target === s) close(); });
  s.querySelector('[data-x]').onclick = () => close();
  const f = s.querySelector('.modal-f');
  actions.forEach(a => {
    const btn = el(`<button class="btn ${a.cls || ''}">${a.icon ? icon(a.icon, 'sm') : ''}${esc(a.label)}</button>`);
    btn.onclick = () => { const r = a.run ? a.run(s) : undefined; if (r !== false) close(a.value); };
    f.appendChild(btn);
  });
  document.body.appendChild(s);
  return { root: s, body: b, close };
}

export function confirmBox(title, text, { ok = 'Confirm', cls = 'primary' } = {}) {
  return new Promise(res => {
    modal({ title, body: `<p style="margin:0">${text}</p>`, onClose: v => res(v === true), actions: [{ label: 'Cancel', value: false }, { label: ok, cls, value: true }] });
  });
}
