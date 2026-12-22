namespace Ratha.Server;

/// <summary>
/// The page at /backend: what the C# server is doing right now (runtime, memory, simulator timing,
/// connected devices, API calls by route). It reads /api/status once a second.
/// </summary>
public static class StatusPage
{
    public const string Html = """
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>RATHA · C# backend</title>
<style>
  :root { --paper:#EDE6D3; --card:#F6F1E3; --ink:#1E2117; --ink3:#6A6B58; --rule:#B8AE92; --rule2:#D3CAB0; --olive:#2B3319; --signal:#E8571B; --ok:#3F7D3A; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--paper); color:var(--ink); font:15px/1.45 "Barlow","Segoe UI",system-ui,sans-serif; }
  header { background:var(--olive); color:#EDE6D3; padding:18px 28px; border-bottom:4px solid var(--signal); display:flex; align-items:baseline; gap:18px; flex-wrap:wrap; }
  header b { font:900 34px/1 "Big Shoulders Stencil Display","Impact",sans-serif; letter-spacing:.04em; }
  header span { font:600 18px "Barlow Condensed","Arial Narrow",sans-serif; letter-spacing:.06em; text-transform:uppercase; }
  header .live { margin-left:auto; font:13px ui-monospace,"IBM Plex Mono",Consolas,monospace; }
  .dot { display:inline-block; width:10px; height:10px; border-radius:5px; background:var(--ok); margin-right:6px; }
  main { max-width:1180px; margin:0 auto; padding:22px 28px 40px; }
  .kpis { display:grid; grid-template-columns:repeat(auto-fit,minmax(170px,1fr)); gap:10px; margin-bottom:16px; }
  .kpi, .plate { background:var(--card); border:1px solid var(--rule); }
  .kpi { padding:10px 12px; }
  .kpi small { display:block; font:600 12px "Barlow Condensed","Arial Narrow",sans-serif; letter-spacing:.06em; text-transform:uppercase; color:var(--ink3); }
  .kpi strong { display:block; font:600 30px/1.15 "Barlow Condensed","Arial Narrow",sans-serif; }
  .kpi em { font-style:normal; font-size:12px; color:var(--ink3); }
  .cols { display:grid; grid-template-columns:1.2fr 1fr; gap:16px; }
  @media (max-width:820px) { .cols { grid-template-columns:1fr; } }
  .plate { margin-bottom:16px; }
  .plate h2 { margin:0; padding:7px 12px; border-bottom:1px solid var(--rule2); font:600 17px "Barlow Condensed","Arial Narrow",sans-serif; letter-spacing:.04em; text-transform:uppercase; display:flex; justify-content:space-between; }
  .plate h2 i { font:400 12px ui-monospace,Consolas,monospace; color:var(--ink3); text-transform:none; letter-spacing:0; }
  table { width:100%; border-collapse:collapse; }
  td { padding:5px 12px; border-bottom:1px solid var(--rule2); vertical-align:top; }
  tr:last-child td { border-bottom:0; }
  td.n { text-align:right; font-family:ui-monospace,"IBM Plex Mono",Consolas,monospace; width:80px; }
  code, .mono { font-family:ui-monospace,"IBM Plex Mono",Consolas,monospace; font-size:13px; }
  .bar { height:6px; background:var(--signal); margin-top:3px; }
  .empty { color:var(--ink3); padding:10px 12px; }
  a { color:#B43C0C; }
  footer { color:var(--ink3); font-size:13px; }
</style>
</head>
<body>
<header><b>RATHA</b><span>Backend · C# / ASP.NET Core</span><div class="live"><span class="dot" id="led"></span><span id="state">connecting…</span></div></header>
<main>
  <div class="kpis" id="kpis"></div>
  <div class="cols">
    <div>
      <section class="plate"><h2>API calls <i>since start, by route</i></h2><table id="routes"></table></section>
      <section class="plate"><h2>Connected devices <i>WebSocket hub</i></h2><table id="clients"></table></section>
    </div>
    <div>
      <section class="plate"><h2>Server <i>this process</i></h2><table id="server"></table></section>
      <section class="plate"><h2>Try it <i>JSON straight from C#</i></h2><table>
        <tr><td><a href="/api/info" target="_blank">/api/info</a></td><td>version, ports, model accuracy</td></tr>
        <tr><td><a href="/api/fleet" target="_blank">/api/fleet</a></td><td>live fleet with AI status</td></tr>
        <tr><td><a href="/api/vehicles/B01?n=20" target="_blank">/api/vehicles/B01</a></td><td>one vehicle: probabilities, RUL, explanation</td></tr>
        <tr><td><a href="/api/alerts" target="_blank">/api/alerts</a></td><td>alert log</td></tr>
        <tr><td><a href="/" target="_blank">/</a></td><td>the web app, served by this backend</td></tr>
      </table></section>
    </div>
  </div>
  <footer>Source: <code>backend/Ratha.Core</code> (simulator, AI) · <code>backend/Ratha.Server</code> (this server) · <code>backend/Ratha.Tests</code> (parity test against the JavaScript version)</footer>
</main>
<script>
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ago = s => s < 60 ? s + ' s' : s < 3600 ? Math.floor(s / 60) + ' min' : (s / 3600).toFixed(1) + ' h';
const kpi = (label, value, note) => `<div class="kpi"><small>${label}</small><strong>${value}</strong><em>${note}</em></div>`;
async function poll() {
  try {
    const s = await (await fetch('/api/status')).json();
    $('led').style.background = 'var(--ok)';
    $('state').textContent = 'live · pid ' + s.pid;
    const acc = s.model.metrics && s.model.metrics.accuracy;
    $('kpis').innerHTML =
      kpi('Uptime', ago(s.uptimeSeconds), s.server) +
      kpi('Memory', s.memoryMb + ' MB', s.threads + ' threads') +
      kpi('Simulator + AI', s.tickMs ? s.tickMs.toFixed(1) + ' ms' : '—', 'per tick, all 12 vehicles · ' + s.ticks + ' ticks') +
      kpi('Fleet', Math.round(s.fleet.readiness * 100) + '%', 'readiness · sim +' + s.fleet.simHours.toFixed(1) + ' h') +
      kpi('AI model', acc ? (acc * 100).toFixed(1) + '%' : '—', 'classifier accuracy') +
      kpi('Devices', s.clients.length, 'connected now');
    const max = Math.max(1, ...s.requests.map(r => r.count));
    $('routes').innerHTML = s.requests.map(r => `<tr><td><code>${esc(r.route)}</code><div class="bar" style="width:${r.count / max * 100}%"></div></td><td class="n">${r.count}</td></tr>`).join('') || '<tr><td class="empty">No API calls yet. Open the web app or the Unity app.</td></tr>';
    $('clients').innerHTML = s.clients.map(c => `<tr><td>${esc(c.name)}<br><span class="mono">${esc(c.device)} · ${esc(c.role)}</span></td><td>${esc(c.page || '')}</td></tr>`).join('') || '<tr><td class="empty">No devices connected.</td></tr>';
    $('server').innerHTML = [['Runtime', s.runtime], ['OS', s.os], ['Web server', s.server], ['Ports', `http ${s.ports.http} · https ${s.ports.https}`], ['Phone address', s.ports.phoneUrl || '—'], ['Model trained', s.model.trainedAt], ['GC (gen 0)', s.gcCollections]]
      .map(([k, v]) => `<tr><td>${k}</td><td class="mono">${esc(v)}</td></tr>`).join('');
  } catch { $('led').style.background = '#B8352A'; $('state').textContent = 'backend not reachable'; }
}
poll(); setInterval(poll, 1000);
</script>
</body>
</html>
""";
}
