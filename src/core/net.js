// REST + WebSocket client with auto-reconnect.
import { state, emit } from './state.js';
import { isPhone } from './dom.js';

async function req(method, url, body) {
  const r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`${method} ${url} → ${r.status}`);
  return r.json();
}
export const api = {
  get: url => req('GET', url),
  post: (url, body) => req('POST', url, body || {}),
  patch: (url, body) => req('PATCH', url, body || {}),
};

let ws = null, retry = 0, queue = [];
const subs = new Set(['fleet']);

export function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.onopen = () => {
    retry = 0;
    state.connected = true;
    emit('connection', true);
    hello();
    subs.forEach(t => t !== 'fleet' && send({ type: 'sub', topic: t, on: true }));
    queue.splice(0).forEach(m => ws.send(m));
  };
  ws.onclose = () => {
    state.connected = false;
    emit('connection', false);
    setTimeout(connect, Math.min(8000, 500 * 2 ** retry++));
  };
  ws.onmessage = ev => {
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }
    switch (m.type) {
      case 'welcome':
        state.myId = m.id; state.fleet = m.fleet; state.alerts = m.alerts || [];
        emit('fleet', m.fleet); emit('alerts', state.alerts); break;
      case 'fleet': state.fleet = m.fleet; emit('fleet', m.fleet); break;
      case 'alert': state.alerts.unshift(m.alert); state.alerts.length = Math.min(120, state.alerts.length); emit('alert', m.alert); emit('alerts', state.alerts); break;
      case 'presence': state.presence = m.list; emit('presence', m.list); break;
      default: emit(m.type, m);
    }
  };
}

export function send(msg) {
  const s = JSON.stringify(msg);
  if (ws && ws.readyState === 1) ws.send(s); else queue.push(s);
}
export function hello() {
  const me = state.me || {};
  send({ type: 'hello', name: me.name || 'Guest', role: me.role || 'trainee', device: isPhone() ? 'phone' : 'desktop' });
}
export function subscribe(topic, onOff = true) {
  onOff ? subs.add(topic) : subs.delete(topic);
  send({ type: 'sub', topic, on: onOff });
}
export function reportPage(page) { send({ type: 'page', page }); }
