// Global app state + event bus.
const listeners = new Map();

export const state = {
  fleet: null,
  alerts: [],
  presence: [],
  info: null,
  me: JSON.parse(localStorage.getItem('ratha.me') || 'null'),
  connected: false,
  myId: null,
};

export function on(evt, fn) {
  if (!listeners.has(evt)) listeners.set(evt, new Set());
  listeners.get(evt).add(fn);
  return () => listeners.get(evt)?.delete(fn);
}
export function emit(evt, data) {
  listeners.get(evt)?.forEach(fn => { try { fn(data); } catch (e) { console.error(e); } });
}

export function saveMe(me) {
  state.me = me;
  localStorage.setItem('ratha.me', JSON.stringify(me));
  emit('me', me);
}

export const prefs = {
  get(k, d) { try { const v = localStorage.getItem('ratha.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { localStorage.setItem('ratha.' + k, JSON.stringify(v)); },
};
