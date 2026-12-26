// Hash router with lazily-loaded page modules.
import { emit } from './state.js';
import { reportPage } from './net.js';

export const ROUTES = [
  { path: '',           num: '01', title: 'Command',              icon: 'layout-dashboard', group: 'Operations', tm: 'TM 9-RATHA-10 · OVERVIEW',    load: () => import('../pages/home.js') },
  { path: 'fleet',      num: '02', title: 'Fleet Readiness',      icon: 'truck',            group: 'Operations', tm: 'TM 9-RATHA-20 · PREDICTIVE MAINTENANCE', load: () => import('../pages/fleet.js') },
  { path: 'twin',       num: '03', title: 'Digital Twin',         icon: 'box',              group: 'Operations', tm: 'TM 9-RATHA-23 · VEHICLE TWIN',  load: () => import('../pages/twin.js') },
  { path: 'diagnose',   num: '04', title: 'AI Diagnostics',       icon: 'stethoscope',      group: 'Operations', tm: 'TM 9-RATHA-24 · TROUBLESHOOTING', load: () => import('../pages/diagnose.js') },
  { path: 'academy',    num: '05', title: 'Training Academy',     icon: 'graduation-cap',   group: 'Training',   tm: 'TC 9-RATHA · INDIVIDUAL TRAINING', load: () => import('../pages/academy.js') },
  { path: 'procedure',  num: '05', title: 'Procedure',            icon: 'list-checks',      hidden: true,         tm: 'TC 9-RATHA · TASK',            load: () => import('../pages/procedure.js') },
  { path: 'challenge',  num: '06', title: 'Fault-Finding Drill',  icon: 'crosshair',        group: 'Training',   tm: 'TC 9-RATHA · COLLECTIVE DRILL', load: () => import('../pages/challenge.js') },
  { path: 'ar',         num: '07', title: 'AR Field Mode',        icon: 'scan-line',        group: 'Extended Reality', tm: 'XR-1 · AUGMENTED REALITY', full: true, load: () => import('../pages/ar.js') },
  { path: 'arvr',       num: '07', title: 'AR in the Headset',    icon: 'scan-line',        hidden: true, full: true, tm: 'XR-1 · AUGMENTED REALITY', load: () => import('../pages/arvr.js') },
  { path: 'vr',         num: '08', title: 'VR Maintenance Bay',   icon: 'glasses',          group: 'Extended Reality', tm: 'XR-2 · VIRTUAL REALITY', full: true, load: () => import('../pages/vr.js') },
  { path: 'vibration',  num: '09', title: 'Vibration Lab',        icon: 'audio-waveform',   group: 'Extended Reality', tm: 'XR-3 · LIVE SENSOR ANALYTICS', load: () => import('../pages/vibration.js') },
  { path: 'sensor',     num: '09', title: 'Phone Sensor Node',    icon: 'smartphone',       hidden: true,         tm: 'XR-3 · SENSOR NODE',          load: () => import('../pages/sensor.js') },
  { path: 'instructor', num: '10', title: 'Instructor Console',   icon: 'radio',            group: 'Command',    tm: 'TC 9-RATHA · INSTRUCTOR',      load: () => import('../pages/instructor.js') },
  { path: 'lab',        num: '11', title: 'Model Lab',            icon: 'brain',            group: 'Command',    tm: 'ML-1 · MODEL CARDS & EVALUATION', load: () => import('../pages/lab.js') },
  { path: 'markers',    num: '07', title: 'AR Marker Sheet',      icon: 'qr-code',          hidden: true,         tm: 'XR-1 · PRINTABLE MARKERS',    load: () => import('../pages/markers.js') },
];

let current = null, cleanup = null, mountEl = null, seq = 0;

export function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [pathPart, query = ''] = raw.split('?');
  const [path, ...rest] = pathPart.split('/');
  return { path: path || '', params: rest.filter(Boolean).map(decodeURIComponent), query: Object.fromEntries(new URLSearchParams(query)) };
}

export function go(path) { location.hash = '#/' + path.replace(/^#?\/?/, ''); }

export function startRouter(container, onRoute) {
  mountEl = container;
  const run = async () => {
    const { path, params, query } = parseHash();
    const route = ROUTES.find(r => r.path === path) || ROUTES[0];
    const my = ++seq;
    if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } cleanup = null; }
    current = route;
    onRoute(route);
    mountEl.innerHTML = '';
    mountEl.scrollTop = 0;
    const page = document.createElement('div');
    page.className = 'page' + (route.full ? ' full' : '');
    mountEl.appendChild(page);
    try {
      const mod = await route.load();
      if (my !== seq) return;
      const end = (await mod.mount(page, { params, query })) || null;
      if (my !== seq) { end?.(); return; }   // left while it was still loading: the page that is open now keeps its own clean-up
      cleanup = end;
    } catch (e) {
      console.error(e);
      page.innerHTML = `<div class="plate"><div class="plate-b"><b>Module failed to load.</b><pre class="mono" style="white-space:pre-wrap">${String(e.stack || e)}</pre></div></div>`;
    }
    reportPage(route.title);
    emit('route', route);
  };
  addEventListener('hashchange', run);
  run();
}

export const currentRoute = () => current;
