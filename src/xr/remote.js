// Bluetooth VR remotes (IRUSU, VR Box, MOCUTE and similar). The mode chosen on the remote (hold @ and press A, B, C or D)
// decides what it pretends to be, so every kind is read and turned into one stick and two actions:
//   game modes   a gamepad, or a keyboard sending arrows, WASD, numpad or iCade letters
//   mouse mode   a mouse; the page takes the pointer, so the stick walks and no cursor is seen
//   music mode   media keys; the browser only passes on play/pause and next/previous track, and only while sound plays.
//                The stick often sends volume keys there, which no browser hands to a page: then holding the trigger walks
// stick: x right, y forward, -1..1.   actions: select (trigger) and back (any other button)
const KEY = 'ratha.remote.3';
const DIR = {
  ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], KeyW: [0, 1], KeyS: [0, -1], KeyA: [-1, 0], KeyD: [1, 0], KeyX: [0, -1],
  Numpad8: [0, 1], Numpad2: [0, -1], Numpad4: [-1, 0], Numpad6: [1, 0], PageUp: [0, 1], PageDown: [0, -1],
  AudioVolumeUp: [0, 1], AudioVolumeDown: [0, -1], VolumeUp: [0, 1], VolumeDown: [0, -1], MediaTrackNext: [1, 0], MediaTrackPrevious: [-1, 0],
  NavigateIn: [0, 1], NavigateOut: [0, -1], SystemNavigationUp: [0, 1], SystemNavigationDown: [0, -1], SystemNavigationLeft: [-1, 0], SystemNavigationRight: [1, 0],
};
const BY_KEYCODE = { 19: 'ArrowUp', 20: 'ArrowDown', 21: 'ArrowLeft', 22: 'ArrowRight', 38: 'ArrowUp', 40: 'ArrowDown', 37: 'ArrowLeft', 39: 'ArrowRight' };
const ICADE_UP = { KeyE: 'KeyW', KeyZ: 'KeyX', KeyQ: 'KeyA', KeyC: 'KeyD' };                    // iCade sends another letter when the stick is let go
const ICADE_BTN_UP = new Set(['KeyT', 'KeyR', 'KeyF', 'KeyN', 'KeyM', 'KeyP', 'KeyG', 'KeyV']);
const BACK = new Set(['Escape', 'Backspace', 'BrowserBack', 'GoBack', 'ContextMenu', 'BrowserHome', 'KeyBack']);
const SELECT = new Set(['keys:Enter', 'keys:NumpadEnter', 'keys:Space', 'keys:Select', 'keys:MediaPlayPause', 'mouse:0', 'media:play']);
const PAD_BACK = new Set(['gamepad:1', 'gamepad:3', 'gamepad:8', 'gamepad:9', 'gamepad:16']);
const IGNORE = new Set(['Eject', 'Power', 'Sleep', 'WakeUp', 'Unidentified']);                   // sent while the remote changes its mode

/** `spray()` says whether holding the trigger does something of its own right now. `hold`: a press only counts as a click once it is let go, so holding can mean something else:
 *  `heldFor()` says for how many milliseconds the trigger has been down, `claim()` takes the press, which then is no click any more.
 *  `mouse`: off where a mouse is just a mouse, as on a laptop. */
export function createRemote({ onSelect, onBack, onSeen, onRelease, spray = () => false, hold = false, mouse: useMouse = true }) {
  let saved = {}; try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* first use */ }
  const held = new Map(), r = { stick: { x: 0, y: 0 }, kind: null, triggers: saved.triggers || {}, turn: saved.turn || 0, learning: false, last: '', count: 0, autoWalk: 0, down: false, stickKinds: new Set(), stickWhat: '' };
  let icade = false, padDown = new Set(), mouse = { x: 0, y: 0, t: 0 }, at = null, on = false, padsKnown = new Set(), queue = [], flushAt = 0;
  const save = () => localStorage.setItem(KEY, JSON.stringify({ triggers: r.triggers, turn: r.turn }));
  Object.defineProperty(r, 'learned', { get: () => Object.values(r.triggers)[0] || null });

  // what arrives is also sent to the laptop, so a remote that behaves oddly can be understood from there
  function log(text) { queue.push(`${(performance.now() / 1000).toFixed(1)} ${text}`); const now = performance.now(); if (now > flushAt) { flushAt = now + 1200; setTimeout(() => { const lines = queue.splice(0, 60); if (lines.length) fetch('/api/client-log', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lines }) }).catch(() => {}); }, 1000); } }
  r.log = log;
  const seen = (kind, what, quiet) => { r.last = what; r.kind = kind; r.count++; if (!quiet) log(`${kind}: ${what}`); onSeen?.(kind, what, false); };
  const stickSeen = (kind, what) => { r.stickWhat = what; if (r.stickKinds.has(kind)) return; r.stickKinds.add(kind); log(`stick works (${kind}): ${what}`); onSeen?.(kind, what, false, true); };

  // ---------- one trigger, pressed and let go once, however often the remote repeats itself ----------
  const T = { id: null, t0: 0, last: 0, up: 0, wait: false, walk: false, off: 0, clean: false }; let lastSelect = 0;
  const isTrigger = (kind, id) => (r.triggers[kind] ? r.triggers[kind] === id : SELECT.has(id) || (kind !== 'keys' && !PAD_BACK.has(id) && !/^mouse:/.test(id)));
  function press(kind, id) {
    const now = performance.now(), name = id.split(':')[1];
    if (T.id === id && (now - T.last < 650 || r.down)) { clearTimeout(T.off); T.off = T.up = 0; T.last = now; return; }   // still the same press
    if (IGNORE.has(name)) { log(`mode key: ${name}`); return; }
    seen(kind, id); lockMouse();
    if (r.learning && !BACK.has(name)) { r.triggers[kind] = id; r.learning = false; save(); onSeen?.(kind, id, true); return; }
    if (BACK.has(name) || !isTrigger(kind, id)) return onBack();
    if (now - lastSelect < 70) return; lastSelect = now;                                             // one press can arrive as a key and as a gamepad button
    Object.assign(T, { id, t0: now, last: now, up: 0, walk: false, wait: hold || (!r.stickKinds.has(kind) && !spray()) }); r.down = true; r.count++;
    if (!T.wait) onSelect();
  }
  function letGo(id, soon = false) {
    if (!r.down || (id && T.id !== id)) return; clearTimeout(T.off);
    if (soon && !T.clean) { T.up = performance.now(); T.off = setTimeout(() => letGo(id), 90); return; }                       // it may be about to repeat
    r.down = false; T.id = null; const ms = performance.now() - T.t0; if (ms > 350) log(`held ${(ms / 1000).toFixed(1)} s${T.walk ? ', walking' : ''}`);
    if (T.wait && !T.walk) onSelect(); onRelease?.();
  }

  function key(e) {
    if (!on || /input|textarea|select/i.test(e.target?.tagName || '') || e.ctrlKey || e.metaKey || e.altKey || /^F\d+$/.test(e.key)) return;
    let code = e.code && e.code !== 'Unidentified' ? e.code : BY_KEYCODE[e.keyCode] || (e.key && e.key !== 'Unidentified' ? e.key : 'code' + (e.keyCode || e.which || 0));
    if (code.length === 1) code = 'Key' + code.toUpperCase();
    const down = e.type === 'keydown', id = 'keys:' + code; e.preventDefault(); e.stopPropagation(); if (down && e.repeat && hold && !DIR[code] && !ICADE_UP[code] && !isTrigger('keys', id)) return;   // one long press goes back once
    if (ICADE_UP[code]) { if (down) { icade = true; held.delete(ICADE_UP[code]); seen('keys', code); } return; }
    if (DIR[code]) { if (down) { if (!held.has(code)) { seen('keys', code); stickSeen('keys', code); } held.set(code, DIR[code]); } else if (!icade || !/^Key/.test(code)) held.delete(code); return; }
    if (icade && ICADE_BTN_UP.has(code)) { if (down) letGo(); return; }
    if (down) { if (T.id === id && r.down && !T.off) T.clean = true; press('keys', id); } else if (!icade) letGo(id, true);
  }

  // ---------- cursor mode: the page takes the mouse, so the stick gives endless movement and no cursor is seen ----------
  const locked = () => !!document.pointerLockElement; let lockTry = 0;
  function lockMouse(force) {
    if (!on || locked() || (!force && (!r.live || performance.now() - lockTry < 1500 || !(mouse.t && performance.now() - mouse.t < 20000)))) return; lockTry = performance.now();
    try { const p = document.documentElement.requestPointerLock?.(); p?.then?.(() => log('mouse: taken by the page')).catch(e => log('mouse: not taken, ' + e.name)); } catch (e) { log('mouse: not taken, ' + e.name); }
  }
  r.lockMouse = lockMouse;
  function moved(e) {
    if (!on || !useMouse || (e.pointerType && e.pointerType !== 'mouse')) return; if (!e.pointerType && performance.now() - (r.touched || -9999) < 1200) return;
    // the distance is worked out from the position: Android leaves movementX empty while no button is down
    let mx = e.movementX || 0, my = e.movementY || 0; if (!locked()) { const p = { x: e.screenX, y: e.screenY }; if (at) { mx = p.x - at.x; my = p.y - at.y; } else mx = my = 0; at = p; }
    const l = Math.hypot(mx, my); if (l < 0.5) { if (mouse.edge && e.type === 'pointermove') mouse.t = performance.now(); return; }   // pushed against the screen's edge
    const t = performance.now(), fresh = t - mouse.t > 350, k = Math.min(1, 0.45 + l / 7), nx = (mx / l) * k, ny = (-my / l) * k, f = fresh ? 1 : 0.4;
    mouse = { x: mouse.x + (nx - mouse.x) * f, y: mouse.y + (ny - mouse.y) * f, t, edge: !locked() && (e.clientX <= 3 || e.clientY <= 3 || e.clientX >= innerWidth - 4 || e.clientY >= innerHeight - 4) };
    if (fresh) { r.kind = 'mouse'; r.last = 'move'; r.count++; log(`mouse: move ${mx.toFixed(1)},${my.toFixed(1)} buttons ${e.buttons} ${locked() ? 'taken' : 'free'} at ${Math.round(e.clientX)},${Math.round(e.clientY)}`); } stickSeen('mouse', 'cursor mode'); lockMouse();
  }
  function pointer(e) {
    if (e.pointerType !== 'mouse') { r.touched = performance.now(); return; } if (!on || !useMouse) return;
    if (e.type === 'pointerup') return letGo('mouse:' + e.button);
    mouse.t = mouse.t || 1; if (e.target?.closest?.('button, a')) { seen('mouse', 'click'); return; } e.preventDefault(); e.stopPropagation(); if (mouse.t < performance.now() - 15000) mouse.t = performance.now() - 1000; press('mouse', 'mouse:' + e.button);
  }
  const wheel = e => { if (!on || !useMouse) return; e.preventDefault(); mouse = { x: 0, y: e.deltaY < 0 ? 1 : -1, t: performance.now() + 250, edge: false }; seen('mouse', 'wheel'); stickSeen('mouse', 'wheel'); };
  const L = [['keydown', key], ['keyup', key], ['pointerdown', pointer], ['pointerup', pointer], ['pointermove', moved], ['mousemove', moved]];
  L.forEach(([t, f]) => addEventListener(t, f, true)); addEventListener('wheel', wheel, { capture: true, passive: false });
  const pad = e => { log(`gamepad connected: ${e.gamepad.id} | mapping "${e.gamepad.mapping}" | ${e.gamepad.axes.length} axes, ${e.gamepad.buttons.length} buttons`); onSeen?.('gamepad', e.gamepad.id, false); };
  addEventListener('gamepadconnected', pad);

  // ---------- music mode: an almost silent sound keeps the media keys coming to this page ----------
  let player = null;
  r.listenToMediaKeys = () => {
    if (player || !('mediaSession' in navigator)) return;
    const rate = 8000, n = rate * 12, b = new DataView(new ArrayBuffer(44 + n)); const s = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
    s(0, 'RIFF'); b.setUint32(4, 36 + n, true); s(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, rate, true); b.setUint32(28, rate, true); b.setUint16(32, 1, true); b.setUint16(34, 8, true); s(36, 'data'); b.setUint32(40, n, true);
    for (let i = 0; i < n; i++) b.setUint8(44 + i, 128 + (i % 160 === 0 ? 1 : 0));
    player = new Audio(URL.createObjectURL(new Blob([b.buffer], { type: 'audio/wav' }))); player.loop = true; player.volume = 0.05; player.play().then(() => log('media keys: listening')).catch(e => log('media keys: ' + e.name));
    const act = (name, f) => { try { navigator.mediaSession.setActionHandler(name, () => { if (on) f(); player?.play().catch(() => {}); navigator.mediaSession.playbackState = 'playing'; }); } catch { /* not offered here */ } };
    try { navigator.mediaSession.metadata = new MediaMetadata({ title: 'RATHA VR', artist: 'Remote ready' }); } catch { /* optional */ }
    ['play', 'pause', 'stop'].forEach(a => act(a, () => { press('media', 'media:play'); letGo('media:play'); }));
    act('nexttrack', () => { seen('media', 'next'); r.autoWalk = r.autoWalk > 0 ? 0 : 1; }); act('previoustrack', () => { seen('media', 'previous'); r.autoWalk = r.autoWalk < 0 ? 0 : -1; });
  };

  const rest = new Map(), axisLog = new Map();   // where every axis of a gamepad lies when nobody touches it
  r.poll = () => {
    let x = 0, y = r.autoWalk; const t = performance.now();
    held.forEach(([a, b]) => { x += a; y += b; });
    if (mouse.t && (t - mouse.t < 220 || (mouse.edge && t - mouse.t < 1500))) { x += mouse.x; y += mouse.y; }   // at the screen's edge the pointer stops, the stick may not have
    for (const g of navigator.getGamepads?.() || []) {
      if (!g || !g.connected) continue;
      if (!padsKnown.has(g.id)) { padsKnown.add(g.id); rest.set(g.id, [...g.axes]); log(`gamepad: ${g.id} | mapping "${g.mapping}" | ${g.axes.length} axes, ${g.buttons.length} buttons | at rest [${g.axes.map(v => v.toFixed(2)).join(' ')}]`); }
      const r0 = rest.get(g.id), ax = i => { const v = g.axes[i] ?? 0, d = r0[i] ?? 0; return Math.abs(d) > 0.9 ? v - d : v; };   // an axis that rests at its end is a trigger, not a stick
      const b = i => g.buttons[i]?.pressed || (g.buttons[i]?.value || 0) > 0.5, dead = 0.18, n = g.axes.length; let gx = 0, gy = 0;
      for (let i = 0; i + 1 < n; i += 2) if (Math.hypot(ax(i), ax(i + 1)) > dead) { gx = ax(i); gy = -ax(i + 1); break; }
      if (!gx && !gy && n % 2) { const v = ax(n - 1); if (Math.abs(v) > dead) gy = -v; }
      const hat = n > 9 ? g.axes[9] : null; if (!gx && !gy && hat != null && hat >= -1.01 && hat <= 1.01 && Math.abs(hat - r0[9]) > 0.1) { const a = ((hat + 1) / 2) * 7 * (Math.PI / 4); gx = Math.sin(a); gy = Math.cos(a); }
      if (b(12)) gy = 1; if (b(13)) gy = -1; if (b(14)) gx = -1; if (b(15)) gx = 1;
      const pic = g.axes.map(v => v.toFixed(1)).join(' ') + '|' + g.buttons.map((_, i) => (b(i) ? i : '')).join(''), old = axisLog.get(g.id); if (old?.pic !== pic && t - (old?.t || 0) > 250) { axisLog.set(g.id, { pic, t }); if (old) log(`gamepad raw [${pic}]`); }
      if (gx || gy) { x += gx; y += gy; r.kind = 'gamepad'; stickSeen('gamepad', `stick ${gx.toFixed(1)},${gy.toFixed(1)}`); }
      const now = new Set(); g.buttons.forEach((_, i) => { if ((i < 12 || i > 15) && b(i)) now.add(i); });
      now.forEach(i => { if (!padDown.has(i) && on) press('gamepad', 'gamepad:' + i); }); padDown.forEach(i => { if (!now.has(i)) letGo('gamepad:' + i); }); padDown = now;
    }
    if (r.autoWalk && (x || y !== r.autoWalk)) r.autoWalk = 0;
    // while the remote is in a mode whose stick the browser never gets to see, holding the trigger walks
    if (r.down && T.id.startsWith('keys:') && !T.off && t - T.last > 1500 && T.clean) letGo();       // the release got lost
    if (!hold && r.down && T.wait && !x && !y && t - T.t0 > 380) { T.walk = true; y = 1; }
    const a = T.walk && r.down ? 0 : (r.turn * Math.PI) / 2, l = Math.max(1, Math.hypot(x, y)); x /= l; y /= l;
    r.stick.x = x * Math.cos(a) - y * Math.sin(a); r.stick.y = x * Math.sin(a) + y * Math.cos(a);
    return r.stick;
  };
  r.heldFor = () => (r.down ? (T.up || performance.now()) - T.t0 : 0); r.claim = () => { T.walk = true; };
  r.enable = v => { on = v; if (!v) { held.clear(); r.autoWalk = 0; r.live = false; T.wait = false; clearTimeout(T.off); letGo(); if (locked()) document.exitPointerLock(); } };
  /** The next button pressed becomes the trigger. */
  r.learn = () => { r.learning = true; };
  /** For remotes that are held sideways: turns "forward" by a quarter. */
  r.rotate = () => { r.turn = (r.turn + 1) % 4; save(); };
  r.dispose = () => { L.forEach(([t, f]) => removeEventListener(t, f, true)); removeEventListener('wheel', wheel, true); removeEventListener('gamepadconnected', pad); player?.pause(); };
  log(`page opened: ${navigator.userAgent}`);
  return r;
}
