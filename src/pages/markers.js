// Printable ArUco marker sheet for AR marker tracking.
import { icon, esc, $ } from '../core/dom.js';
import { loadAruco, MARKERS } from '../xr/aruco.js';

export async function mount(page) {
  page.innerHTML = `<div class="shead"><span class="n">§7.2</span><h2>AR marker sheet</h2><span class="rule"></span><button class="btn primary" data-print>${icon('printer', 'sm')}Print</button></div>
    <div class="callout note" style="margin-bottom:16px"><div class="ct">${icon('info', 'sm')}How to use</div><p>Print at 100% scale (no “fit to page”). Each black square should measure <b>10 cm</b> — if not, measure it and pick the matching size in AR Field Mode. Place a marker on a table or on the real vehicle; the phone camera anchors the twin to it. Dictionary: ArUco MIP 36h12.</p></div>
    <div class="marker-sheet" data-sheet><div class="empty">Generating markers…</div></div>`;
  $('[data-print]', page).onclick = () => window.print();
  try {
    const { AR } = await loadAruco();
    const dict = new AR.Dictionary('ARUCO_MIP_36h12');
    $('[data-sheet]', page).innerHTML = Object.entries(MARKERS).map(([id, m]) => `<figure class="marker">
      <div class="m">${dict.generateSVG(+id)}</div>
      <figcaption><b>ID ${id}</b> · ${esc(m.label)}<br><span class="mono dim">RATHA · cut along the outer line</span></figcaption></figure>`).join('');
  } catch (e) {
    $('[data-sheet]', page).innerHTML = `<div class="callout warning"><p>Could not load the ArUco library: ${esc(e.message)}</p></div>`;
  }
  return () => {};
}
