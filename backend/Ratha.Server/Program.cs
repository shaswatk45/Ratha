// RATHA backend (ASP.NET Core): fleet simulator, AI assessment, diagnosis, REST API and WebSocket hub.
// Serves the built web app from dist/ and is the server behind the Unity client.
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Extensions.FileProviders;
using Ratha.Core;
using Ratha.Server;

var root = FindRoot();
var data = Path.Combine(root, "data");
var defectDir = Path.Combine(data, "defects");
Directory.CreateDirectory(defectDir);
int httpPort = Port("PORT", 5173), httpsPort = Port("HTTPS_PORT", 5443);

var catalog = Catalog.Load(Path.Combine(root, "public", "models", "kb.json"));
var engine = PdmEngine.Load(Path.Combine(root, "public", "models", "pdm.json"), catalog);
var store = new Store(Path.Combine(data, "db.json"));
var hub = new Hub();
var fleet = new Fleet(catalog, engine, alert => hub.Broadcast(new { type = "alert", alert }));
var gate = new object();   // guards `fleet`
var copilot = new Copilot(catalog, Path.Combine(root, "public", "models", "kb.json"));

var lan = Network.LanAddresses();
var certificate = Network.Certificate(Path.Combine(data, "cert.json"), [.. lan.Select(a => a.Address)]);
var phoneUrl = lan.Length > 0 ? $"https://{lan[0].Address}:{httpsPort}" : null;

var builder = WebApplication.CreateBuilder(new WebApplicationOptions { Args = args, ContentRootPath = root });
builder.Logging.SetMinimumLevel(LogLevel.Warning);
builder.WebHost.ConfigureKestrel(k =>
{
    k.ListenAnyIP(httpPort);
    k.ListenAnyIP(httpsPort, o => o.UseHttps(certificate));
    k.Limits.MaxRequestBodySize = 12 * 1024 * 1024;   // defect photos
});
var app = builder.Build();
app.UseWebSockets();

// ---------- live statistics for the /backend page ----------
var started = DateTime.UtcNow;
var requests = new System.Collections.Concurrent.ConcurrentDictionary<string, long>();
var tickMs = 0.0;
long ticks = 0;
app.Use(async (ctx, next) =>
{
    await next();
    var ep = (ctx.GetEndpoint() as RouteEndpoint)?.RoutePattern.RawText;
    if (ep != null && ep.StartsWith("/api") && ep != "/api/status") requests.AddOrUpdate($"{ctx.Request.Method} {ep}", 1, (_, n) => n + 1);
});

// ---------- static files ----------
void Serve(string url, string dir)
{
    if (Directory.Exists(dir)) app.UseStaticFiles(new StaticFileOptions { RequestPath = url, FileProvider = new PhysicalFileProvider(dir) });
}
Serve("/defects", defectDir);
Serve("/models", Path.Combine(root, "public", "models"));
Serve("/vendor/mediapipe", Path.Combine(root, "node_modules", "@mediapipe", "tasks-vision", "wasm"));
var dist = Path.Combine(root, "dist");
Serve("", dist);

// ---------- REST: fleet ----------
app.MapGet("/api/info", () => new
{
    name = "RATHA", version = "1.1.0", backend = "C# / ASP.NET Core " + Environment.Version, lan, httpPort, httpsPort, phoneUrl,
    model = engine.Bundle.Metrics, trainedAt = engine.Bundle.TrainedAt, copilotLLM = Copilot.Enabled,
});
app.MapGet("/api/fleet", () => { lock (gate) return fleet.Snapshot(); });
app.MapGet("/api/alerts", () => { lock (gate) return fleet.Alerts.ToArray(); });
app.MapGet("/api/presence", () => hub.Presence());
app.MapGet("/backend", () => Results.Content(StatusPage.Html, "text/html"));
app.MapGet("/api/status", () =>
{
    var me = System.Diagnostics.Process.GetCurrentProcess();
    object fleetNow;
    lock (gate) fleetNow = new { fleet.SimHours, fleet.Speed, readiness = fleet.Snapshot().Readiness, vehicles = fleet.Snapshot().Vehicles.Length };
    return new
    {
        runtime = System.Runtime.InteropServices.RuntimeInformation.FrameworkDescription,
        os = System.Runtime.InteropServices.RuntimeInformation.OSDescription,
        server = "Kestrel (ASP.NET Core)",
        pid = Environment.ProcessId,
        uptimeSeconds = (int)(DateTime.UtcNow - started).TotalSeconds,
        memoryMb = Math.Round(me.WorkingSet64 / 1048576.0, 1),
        threads = me.Threads.Count,
        gcCollections = GC.CollectionCount(0),
        ticks, tickMs = Math.Round(tickMs, 2),
        fleet = fleetNow,
        clients = hub.Presence(),
        requests = requests.OrderByDescending(r => r.Value).Select(r => new { route = r.Key, count = r.Value }),
        model = new { engine.Bundle.TrainedAt, engine.Bundle.Metrics },
        ports = new { http = httpPort, https = httpsPort, phoneUrl },
    };
});

app.MapGet("/api/vehicles/{id}", (string id, int? n, string? truth) =>
{
    VehicleDetail? d;
    lock (gate) d = fleet.Detail(id, n ?? 240);
    if (d == null) return Results.NotFound(new { error = "unknown vehicle" });
    var o = JsonSerializer.SerializeToNode(d.Summary, Json.Options)!.AsObject();
    o["assessment"] = JsonSerializer.SerializeToNode(d.Assessment, Json.Options);
    o["history"] = JsonSerializer.SerializeToNode(d.History, Json.Options);
    o["hiHistory"] = JsonSerializer.SerializeToNode(d.HiHistory, Json.Options);
    o["typeInfo"] = JsonSerializer.SerializeToNode(d.TypeInfo, Json.Options);
    if (!string.IsNullOrEmpty(truth)) o["truth"] = new JsonObject { ["damage"] = JsonSerializer.SerializeToNode(d.Damage, Json.Options) };   // instructor view only
    return Results.Json(o);
});
app.MapPost("/api/vehicles/{id}/inject", (string id, InjectRequest r) =>
{
    lock (gate) return new { ok = fleet.Inject(id, r.Fault, r.D is { } d ? Math.Clamp(d, 0, 1) : null, r.Rate) };
});
app.MapPost("/api/vehicles/{id}/repair", (string id, RepairRequest r) =>
{
    bool ok;
    lock (gate) ok = fleet.Repair(id, r.Fault);
    store.CloseWorkOrders(id, r.Fault);
    return new { ok };
});
app.MapPost("/api/vehicles/{id}/whatif", (string id, WhatIfRequest r) =>
{
    lock (gate) return fleet.Imagine(id, r.Sensor ?? "", Math.Clamp(r.Shift, -20, 20)) is { } w ? Results.Json(w, Json.Options) : Results.NotFound(new { error = "unknown vehicle or sensor" });
});
app.MapPost("/api/sim", (SimRequest r) =>
{
    lock (gate)
    {
        if (r.Speed is { } s) fleet.Speed = Math.Clamp(s, 0, 32);
        if (r.RandomFaults is { } on) fleet.RandomFaults = on;
        hub.Broadcast(new { type = "fleet", fleet = fleet.Snapshot() });
        return new { speed = fleet.Speed, randomFaults = fleet.RandomFaults };
    }
});

// ---------- REST: Bayesian diagnosis ----------
// Combines the crew's complaint, answered questions, test results and (for a fleet vehicle) the AI classifier.
app.MapPost("/api/diagnose", (DiagnoseRequest r) =>
{
    IReadOnlyDictionary<string, double>? ml = null;
    if (r.Vehicle != null) lock (gate) ml = fleet.Probabilities(r.Vehicle);
    var dx = new Diagnoser(catalog, ml);
    var symptoms = Diagnoser.ParseSymptoms(catalog, r.Complaint ?? "");
    foreach (var s in symptoms) dx.Observe(s.Id, s.Present);
    foreach (var (id, value) in r.Evidence ?? []) dx.Observe(id, value);   // explicit answers win over parsed text
    return new { ranked = dx.Ranked(), tests = dx.RankTests(), question = dx.BestQuestion(), symptoms };
});

// ---------- REST: work orders, defects, training results ----------
static long Now() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
IResult Records(string name) => Results.Content(store.ReadAll(name), "application/json");

app.MapGet("/api/workorders", () => Records("workorders"));
app.MapPost("/api/workorders", (JsonObject body) =>
{
    var wo = store.Add("workorders", body, (o, count) => { o["id"] = $"WO-{1040 + count + 1}"; o["created"] = Now(); o["status"] ??= "open"; });
    hub.Broadcast(new { type = "workorder", wo });
    return wo;
});
app.MapPatch("/api/workorders/{id}", (string id, JsonObject body) =>
{
    var wo = store.UpdateWorkOrder(id, body);
    if (wo == null) return Results.NotFound(new { error = "unknown work order" });
    if (Store.Text(body, "status") == "done" && Store.Text(wo, "vehicle") is { } vehicle)
        lock (gate) fleet.Repair(vehicle, Store.Text(wo, "fault"));
    return Results.Json(wo);
});

app.MapGet("/api/defects", () => Records("defects"));
app.MapPost("/api/defects", (JsonObject body) =>
{
    var id = "DF-" + Now().ToString("X");
    string? file = null;
    if (Store.Text(body, "image") is { } image && image.StartsWith("data:image/") && image.IndexOf(',') is > 0 and var comma)
    {
        byte[] bytes;
        try { bytes = Convert.FromBase64String(image[(comma + 1)..]); }
        catch (FormatException) { return Results.BadRequest(new { error = "image is not valid base64" }); }
        File.WriteAllBytes(Path.Combine(defectDir, id + ".jpg"), bytes);
        file = $"/defects/{id}.jpg";
    }
    body.Remove("image");
    var defect = store.Add("defects", body, (o, _) => { o["id"] = id; o["ts"] = Now(); o["file"] = file; });
    hub.Broadcast(new { type = "defect", defect });
    return Results.Json(defect);
});

app.MapGet("/api/results", () => Records("results"));
app.MapPost("/api/results", (JsonObject body) =>
{
    var result = store.Add("results", body, (o, _) => { o["id"] = Now(); o["ts"] = Now(); });
    hub.Broadcast(new { type = "result", result });
    return result;
});

// ---------- messages from a phone that has no visible console (VR remote signals) ----------
var clientLog = new System.Collections.Concurrent.ConcurrentQueue<string>();
app.MapPost("/api/client-log", (ClientLog r) =>
{
    foreach (var line in (r.Lines ?? []).Take(60)) clientLog.Enqueue(line.Length > 300 ? line[..300] : line);
    while (clientLog.Count > 400) clientLog.TryDequeue(out _);
    return Results.Ok();
});
app.MapGet("/api/client-log", () => clientLog.ToArray());

// ---------- REST: copilot ----------
// Web app: it finds the manual passages itself and answers from them when Claude is not available (503).
app.MapPost("/api/copilot", async (CopilotRequest r, CancellationToken stop) =>
{
    if (string.IsNullOrWhiteSpace(r.Q)) return Results.BadRequest(new { error = "missing question" });
    var docs = string.Join("\n\n", (r.Passages ?? []).Take(8).Select((p, i) => $"[{i + 1}] {p.Title} ({p.Ref})\n{p.Text}"));
    var context = r.Context is { ValueKind: JsonValueKind.Object } c ? c.GetRawText() : "";
    var answer = await copilot.AskClaude(r.Q, $"Manual passages:\n\n{docs}\n\nCurrent context: {(context.Length > 800 ? context[..800] : context)}", stop);
    return answer == null ? Results.Json(new { error = "LLM copilot not configured" }, statusCode: 503) : Results.Json(answer, Json.Options);
});
// Unity app: always answers, from the live state of the vehicle.
app.MapPost("/api/ask", async (AskRequest r, CancellationToken stop) =>
{
    if (string.IsNullOrWhiteSpace(r.Q)) return Results.BadRequest(new { error = "missing question" });
    FleetSnapshot now; VehicleDetail? v;
    lock (gate) { now = fleet.Snapshot(); v = fleet.Detail(r.Vehicle ?? now.Vehicles[0].Id, 1); }
    if (v == null) return Results.NotFound(new { error = "unknown vehicle" });
    return Results.Json(await copilot.AskClaude(r.Q, copilot.Facts(now, v), stop) ?? copilot.Compose(r.Q, now, v), Json.Options);
});
app.Map("/api/{**rest}", () => Results.NotFound(new { error = "unknown endpoint" }));

// ---------- WebSocket ----------
app.Map("/ws", async (HttpContext ctx) =>
{
    if (!ctx.WebSockets.IsWebSocketRequest) { ctx.Response.StatusCode = StatusCodes.Status400BadRequest; return; }
    using var ws = await ctx.WebSockets.AcceptWebSocketAsync();
    using var stop = CancellationTokenSource.CreateLinkedTokenSource(ctx.RequestAborted, app.Lifetime.ApplicationStopping);
    await hub.Serve(ws, id => { lock (gate) return new { type = "welcome", id, fleet = fleet.Snapshot(), alerts = fleet.Alerts.Take(20).ToArray() }; }, stop.Token);
});

// ---------- web app: every other address opens the single-page app ----------
app.MapFallback(() => File.Exists(Path.Combine(dist, "index.html"))
    ? Results.File(Path.Combine(dist, "index.html"), "text/html")
    : Results.Text("RATHA API is running. Build the web app with `npm run build` to serve it here.", statusCode: 404));

// ---------- run ----------
await app.StartAsync();
// .NET compiles each method on first use; doing that now keeps the first click of a demo fast
lock (gate) { fleet.Detail(fleet.Snapshot().Vehicles[0].Id); fleet.Imagine(fleet.Snapshot().Vehicles[0].Id, Physics.HealthSensors[0], 1); }
var warm = new Diagnoser(catalog, null);
foreach (var s in Diagnoser.ParseSymptoms(catalog, "engine is overheating, no smoke")) warm.Observe(s.Id, s.Present);
JsonSerializer.Serialize(new { ranked = warm.Ranked(), tests = warm.RankTests(), question = warm.BestQuestion() }, Json.Options);
Console.WriteLine($"""

      RATHA backend - C# / ASP.NET Core {Environment.Version}

      Laptop  ->  http://localhost:{httpPort}
      Phone   ->  {phoneUrl ?? "(no Wi-Fi address found)"}   (same Wi-Fi; accept the certificate warning once)
      Model   ->  trained {engine.Bundle.TrainedAt}
      VR      ->  {(phoneUrl == null ? "(no Wi-Fi address found)" : phoneUrl + "/vr")}   (phone in a headset; http://localhost:{httpPort}/vr shows the QR code)
      AR      ->  {(phoneUrl == null ? "(no Wi-Fi address found)" : phoneUrl + "/ar")}   (the same headset with its front open: a tank in your own room)
      Status  ->  http://localhost:{httpPort}/backend
    """);

using var timer = new PeriodicTimer(TimeSpan.FromSeconds(1));
try
{
    while (await timer.WaitForNextTickAsync(app.Lifetime.ApplicationStopping))
        lock (gate)
        {
            var t0 = System.Diagnostics.Stopwatch.GetTimestamp();
            fleet.Tick();
            var ms = System.Diagnostics.Stopwatch.GetElapsedTime(t0).TotalMilliseconds;
            if (ms > 0.05) tickMs = ms;   // last tick that simulated sensors and ran the AI on all 12 vehicles
            ticks++;
            hub.Broadcast(new { type = "fleet", fleet = fleet.Snapshot() }, "fleet");
        }
}
catch (OperationCanceledException) { /* Ctrl+C */ }
await app.WaitForShutdownAsync();

static int Port(string name, int fallback) => int.TryParse(Environment.GetEnvironmentVariable(name), out var p) ? p : fallback;

/// <summary>The project folder: the closest parent that holds the trained model.</summary>
static string FindRoot()
{
    for (var d = new DirectoryInfo(AppContext.BaseDirectory); d != null; d = d.Parent)
        if (File.Exists(Path.Combine(d.FullName, "public", "models", "pdm.json"))) return d.FullName;
    throw new FileNotFoundException("public/models/pdm.json not found above " + AppContext.BaseDirectory + ". Run `npm run train` first.");
}

record WhatIfRequest(string? Sensor, double Shift);
record ClientLog(string[]? Lines);
record AskRequest(string? Q, string? Vehicle);
record Passage(string? Title, string? Ref, string? Text);
record CopilotRequest(string? Q, Passage[]? Passages, JsonElement? Context);
record InjectRequest(string? Fault, double? D, double? Rate);
record RepairRequest(string? Fault);
record SimRequest(double? Speed, bool? RandomFaults);
record DiagnoseRequest(string? Vehicle, string? Complaint, Dictionary<string, bool>? Evidence);
