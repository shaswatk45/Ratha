// Checks that the C# core gives the same answers as the JavaScript core.
// golden.json holds the JavaScript outputs (written by ml/golden.mjs). Exit code 1 on any mismatch.
using System.Text.Json;
using Ratha.Core;

const double Tolerance = 1e-9;   // relative; allows for last-digit differences between the two maths libraries
int compared = 0, failed = 0;

string Here(string f) => Path.Combine(AppContext.BaseDirectory, f);
using var golden = JsonDocument.Parse(File.ReadAllText(Here("golden.json")));
var g = golden.RootElement;
var cat = Catalog.Load(Here("models/kb.json"));
var engine = PdmEngine.Load(Here("models/pdm.json"), cat);

// ---------- fleet, alerts and vehicle detail ----------
var fleet = new Fleet(cat, engine) { Speed = 1 };
void Run(int n) { for (int i = 0; i < n; i++) fleet.Tick(); }
Action[] script =
[
    () => { },
    () => Run(60),
    () => fleet.Inject("A01", "TURBO", 0.5),
    () => Run(40),
    () => { fleet.Repair("B01", "COOL"); fleet.Repair("A02"); },
    () => Run(700),
];
var frames = g.GetProperty("frames");
Section($"Fleet: {frames.GetArrayLength()} snapshots of a scripted run", () =>
{
    for (int i = 0; i < script.Length; i++)
    {
        script[i]();
        Compare(frames[i].GetProperty("label").GetString()!, frames[i].GetProperty("snapshot"), fleet.Snapshot());
    }
});
Section("Fleet: alert log", () => Compare("alerts", g.GetProperty("alerts"), fleet.Alerts));
Section("Vehicle detail: assessment, explanation, history, trend", () =>
{
    var want = g.GetProperty("detail");
    var got = fleet.Detail("A05", 60)!;
    Compare("assessment", want.GetProperty("assessment"), got.Assessment);
    Compare("history", want.GetProperty("history"), got.History);
    Compare("hiHistory", want.GetProperty("hiHistory"), got.HiHistory);
    Compare("typeInfo", want.GetProperty("typeInfo"), got.TypeInfo);
    Compare("damage", want.GetProperty("truth").GetProperty("damage"), got.Damage);
});

// ---------- diagnosis ----------
Section("Bayesian diagnosis: ranking, next tests, best question", () =>
{
    foreach (var (c, i) in g.GetProperty("diagnoses").EnumerateArray().Select((c, i) => (c, i)))
    {
        var dx = new Diagnoser(cat, c.GetProperty("ml").Deserialize<Dictionary<string, double>>());
        foreach (var e in c.GetProperty("evidence").EnumerateObject()) dx.Observe(e.Name, e.Value.GetBoolean());
        Compare($"case {i} ranked", c.GetProperty("ranked"), dx.Ranked());
        Compare($"case {i} tests", c.GetProperty("tests"), dx.RankTests().Select(t => new { t.Test.Id, t.Gain, t.PPos, t.PerMin }));
        Compare($"case {i} question", c.GetProperty("question"), dx.BestQuestion()?.Id);
    }
});
Section("Complaint text: symptom extraction", () =>
{
    foreach (var c in g.GetProperty("complaints").EnumerateArray())
        Compare(c.GetProperty("text").GetString()!, c.GetProperty("found"), Diagnoser.ParseSymptoms(cat, c.GetProperty("text").GetString()!));
});

Console.WriteLine($"\n{compared} values compared, {failed} different\n");
return failed == 0 && compared > 0 ? 0 : 1;

void Section(string name, Action check)
{
    int f = failed, n = compared;
    check();
    Console.WriteLine($"  {(failed == f ? "PASS" : "FAIL")}  {name}  ({compared - n} values)");
}

void Compare(string path, JsonElement want, object? got) => Walk(path, want, JsonSerializer.SerializeToElement(got, Json.Options));

// Everything the JavaScript version outputs must be present and equal here.
void Walk(string path, JsonElement want, JsonElement got)
{
    if (want.ValueKind == JsonValueKind.Object && got.ValueKind == JsonValueKind.Object)
    {
        foreach (var p in want.EnumerateObject())
            if (got.TryGetProperty(p.Name, out var v)) Walk($"{path}.{p.Name}", p.Value, v);
            else Fail(path, $"'{p.Name}' is missing");
        return;
    }
    if (want.ValueKind == JsonValueKind.Array && got.ValueKind == JsonValueKind.Array)
    {
        if (want.GetArrayLength() != got.GetArrayLength()) { Fail(path, $"length {want.GetArrayLength()} in JS, {got.GetArrayLength()} in C#"); return; }
        for (int i = 0; i < want.GetArrayLength(); i++) Walk($"{path}[{i}]", want[i], got[i]);
        return;
    }
    compared++;
    bool same = want.ValueKind == JsonValueKind.Number && got.ValueKind == JsonValueKind.Number
        ? Math.Abs(want.GetDouble() - got.GetDouble()) <= Tolerance * Math.Max(1, Math.Abs(want.GetDouble()))
        : want.ValueKind == got.ValueKind && want.ToString() == got.ToString();
    if (!same) Fail(path, $"JS {want}, C# {got}");
}

void Fail(string path, string why)
{
    if (++failed <= 20) Console.WriteLine($"    {path}: {why}");
}
