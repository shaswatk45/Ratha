using System.Text.Json;

namespace Ratha.Core;

public sealed record Alert(int Id, long Ts, double SimHours, string Vehicle, string Name, string Level, string Text, string? Fault);
public sealed record RulBand(double Mean, double Lo, double Hi);
public sealed record AnomalySummary(double Score, bool Alarm);
public sealed record HistoryPoint(int K, double Hi, double? Rul, double? Lo, double? Up, string Top, double Score);

/// <summary>One vehicle as shown on the fleet board.</summary>
public sealed record VehicleSummary(
    string Id, string Name, string Type, string Hull, string Climate, string Mix, double Hours,
    string Status, double Hi, string Top, double TopProb, bool Faulty, string? Failed,
    RulBand? Rul, AnomalySummary Anomaly, Dictionary<string, double> Health, Dictionary<string, double> Probs, Dictionary<string, double> Last);

/// <summary>Extra data for the digital-twin page of one vehicle.</summary>
public sealed record VehicleDetail(
    VehicleSummary Summary, Assessment Assessment, Dictionary<string, double>[] History, HistoryPoint[] HiHistory,
    JsonElement TypeInfo, Dictionary<string, double> Damage);

/// <summary>A vehicle's assessment with one sensor moved by Delta (in the sensor's unit) to Value.</summary>
public sealed record WhatIf(string Sensor, double Value, double Delta, Assessment Assessment);

public sealed record FleetSnapshot(long T, double SimHours, double Speed, bool RandomFaults, Dictionary<string, int> Counts, double Readiness, VehicleSummary[] Vehicles);

/// <summary>
/// Live fleet: every vehicle is simulated, worn and assessed by the AI engine.
/// Not thread-safe; the server serialises access.
/// </summary>
public sealed class Fleet
{
    private const int HistoryLength = 480;   // samples kept per vehicle (240 engine-hours)

    // Seeded scenario so every demo starts with something to find.
    private static readonly Dictionary<string, (string Fault, double D)> SeedFaults = new()
    {
        ["A02"] = ("AIRF", 0.24), ["A05"] = ("TURBO", 0.36), ["B01"] = ("COOL", 0.62),
        ["B03"] = ("TRANS", 0.16), ["B04"] = ("HYD", 0.08), ["M02"] = ("BATT", 0.30),
    };

    private sealed class Damage(string fault) { public readonly string Fault = fault; public double D, Rate; }

    private sealed class Vehicle(FleetEntry info, Rng rng)
    {
        public readonly FleetEntry Info = info;
        public readonly Rng Rng = rng;
        public readonly List<Damage> Damage = [];
        public readonly List<Sample> Buffer = [];
        public readonly HashSet<string> Alerted = [];
        public double Hours;
        public string? Failed;
        public Assessment Assessment = null!;   // set by AssessAll in the Fleet constructor
        public string LastStatus = "FMC", LastTop = "NOM";
        public IEnumerable<(string, double)> DamageLevels => Damage.Select(x => (x.Fault, x.D));
    }

    private readonly Catalog _cat;
    private readonly PdmEngine _engine;
    private readonly Action<Alert> _onAlert;
    private readonly Vehicle[] _vehicles;
    private double _pending;
    private int _alertSeq = 1;

    public List<Alert> Alerts { get; } = [];
    public double SimHours { get; private set; }
    /// <summary>Samples per one-second tick. The default, "Demo", is one sample every 50 s.</summary>
    public double Speed { get; set; } = 0.02;
    public bool RandomFaults { get; set; } = true;

    public Fleet(Catalog cat, PdmEngine engine, Action<Alert>? onAlert = null)
    {
        _cat = cat;
        _engine = engine;
        _onAlert = onAlert ?? (_ => { });
        _vehicles = cat.Fleet.Select(Create).ToArray();
        AssessAll(silent: true);
    }

    private static double Round(double v) => Math.Floor(v + 0.5);   // same rule as JavaScript's Math.round
    private static List<Sample> Tail(List<Sample> b, int n) => b.GetRange(Math.Max(0, b.Count - n), Math.Min(n, b.Count));

    private static Vehicle Create(FleetEntry info, int i)
    {
        var rng = new Rng((uint)(1000 + i * 37));
        var v = new Vehicle(info, rng) { Hours = 1200 + Round(rng.Next() * 2400) };
        var rate = Physics.RandomRate(rng);
        bool seeded = SeedFaults.TryGetValue(info.Id, out var seed);
        double d = 0;
        for (int k = 0; k < HistoryLength; k++)   // history up to now, ramping to the seeded damage
        {
            var cond = Physics.SampleCondition(rng, info.Mix, info.Climate, k * Sim.DtHours);
            if (seeded) d = Math.Max(d, seed.D * Math.Pow(1 - (HistoryLength - k) / (double)HistoryLength, 1.6));
            v.Buffer.Add(Physics.ReadSensors(cond, seeded ? [(seed.Fault, d)] : [], rng));
        }
        if (seeded) v.Damage.Add(new Damage(seed.Fault) { D = seed.D, Rate = rate });
        return v;
    }

    private Vehicle? Find(string id) => Array.Find(_vehicles, v => v.Info.Id == id);

    /// <summary>Call once a second.</summary>
    public void Tick()
    {
        if (Speed <= 0) return;
        _pending += Speed;
        if (_pending < 0.999) return;
        for (; _pending >= 0.999; _pending--)
        {
            SimHours += Sim.DtHours;
            foreach (var v in _vehicles) Step(v);
        }
        AssessAll();
    }

    private void Step(Vehicle v)
    {
        var cond = Physics.SampleCondition(v.Rng, v.Info.Mix, v.Info.Climate, SimHours);
        v.Hours += Sim.DtHours;
        foreach (var x in v.Damage)
        {
            if (x.D >= 1) continue;
            x.D = Physics.StepDamage(x.D, x.Rate, cond, v.Rng);
            if (x.D >= 1 && v.Failed == null)
            {
                v.Failed = x.Fault;
                Raise(v, "critical", $"{_cat.FaultById[x.Fault].Name} — functional failure. Vehicle grounded.", x.Fault);
            }
        }
        if (RandomFaults && v.Damage.Count == 0 && v.Rng.Next() < Sim.DtHours / 2600)   // rare spontaneous onset
        {
            var fault = v.Rng.Pick(_cat.Faults[1..]).Id;
            v.Damage.Add(new Damage(fault) { D = 0.001, Rate = Physics.RandomRate(v.Rng) });
        }
        v.Buffer.Add(Physics.ReadSensors(cond, v.DamageLevels, v.Rng));
        if (v.Buffer.Count > HistoryLength) v.Buffer.RemoveAt(0);
    }

    private void AssessAll(bool silent = false)
    {
        foreach (var v in _vehicles)
        {
            var a = _engine.Assess(Tail(v.Buffer, Sim.Window));
            if (v.Failed != null) { a.Status = "NMC"; a.Hi = Math.Min(a.Hi, 0.05); a.Rul = new RulEstimate(0, 0, 0, 0, []); }
            v.Assessment = a;
            if (!silent) Watch(v, a);
            v.LastStatus = a.Status;
        }
    }

    private static int Rank(string status) => status switch { "NMC" => 2, "PMC" => 1, _ => 0 };

    /// <summary>Raises an alert when the AI first names a fault, or when readiness drops.</summary>
    private void Watch(Vehicle v, Assessment a)
    {
        if (a.Faulty && a.TopProb > 0.7 && v.LastTop != a.Top && v.Alerted.Add(a.Top))
        {
            var r = a.Rul is { } x ? $" RUL {Round(x.Mean)} h (90%: {Round(x.Lo)}–{Round(x.Hi)} h)." : "";
            Raise(v, "caution", $"AI predicts {_cat.FaultById[a.Top].Name} ({Round(a.TopProb * 100)}%).{r}", a.Top);
        }
        if (a.Faulty) v.LastTop = a.Top;
        if (Rank(a.Status) > Rank(v.LastStatus) && v.Failed == null)
            Raise(v, a.Status == "NMC" ? "warning" : "caution", $"Readiness {v.LastStatus} → {a.Status}.", a.Top);
    }

    private void Raise(Vehicle v, string level, string text, string? fault)
    {
        var al = new Alert(_alertSeq++, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), SimHours, v.Info.Id, v.Info.Name, level, text, fault);
        Alerts.Insert(0, al);
        if (Alerts.Count > 120) Alerts.RemoveAt(120);
        _onAlert(al);
    }

    /// <summary>Instructor action: plant a fault. The assessment window is refreshed so it shows at once.</summary>
    public bool Inject(string id, string? fault, double? severity = null, double? rate = null)
    {
        if (Find(id) is not { } v || fault is null or "NOM" || !_cat.FaultById.TryGetValue(fault, out var f)) return false;
        var d = severity ?? 0.35;
        var x = v.Damage.Find(e => e.Fault == fault);
        if (x == null) v.Damage.Add(x = new Damage(fault));
        x.D = Math.Max(x.D, d);
        x.Rate = rate is > 0 ? rate.Value : Math.Max(x.Rate, 0.0035);
        v.Alerted.Remove(fault);
        Resample(v);
        Raise(v, "info", $"Instructor injected fault: {f.Name} at {Round(d * 100)}% severity.", fault);
        AssessAll();
        return true;
    }

    /// <summary>Clears one fault, or all of them when fault is null, and returns the vehicle to service.</summary>
    public bool Repair(string id, string? fault = null)
    {
        if (Find(id) is not { } v) return false;
        foreach (var x in v.Damage.Where(x => fault == null || x.Fault == fault)) v.Alerted.Remove(x.Fault);
        v.Damage.RemoveAll(x => fault == null || x.Fault == fault);
        if (fault == null || v.Failed == fault) v.Failed = null;
        v.LastTop = "NOM";
        Resample(v);
        var what = fault != null && _cat.FaultById.TryGetValue(fault, out var f) ? ": " + f.Name : "";
        Raise(v, "info", $"Maintenance completed{what}. Returned to service.", fault);
        AssessAll(silent: true);
        return true;
    }

    /// <summary>Rewrites the assessment window so it reflects the vehicle's current damage.</summary>
    private void Resample(Vehicle v)
    {
        for (int k = v.Buffer.Count - Sim.Window; k < v.Buffer.Count; k++)
            v.Buffer[k] = Physics.ReadSensors(Physics.SampleCondition(v.Rng, v.Info.Mix, v.Info.Climate, SimHours), v.DamageLevels, v.Rng);
    }

    /// <summary>Assesses a vehicle as if one sensor read differently. Changes nothing in the fleet.</summary>
    public WhatIf? Imagine(string id, string sensor, double sd)
    {
        if (Find(id) is not { } v || !Physics.HealthSensors.Contains(sensor)) return null;
        var (win, delta) = _engine.Shift(Tail(v.Buffer, Sim.Window), sensor, sd);
        return new WhatIf(sensor, win[^1].ToDictionary()[sensor], delta, _engine.Assess(win));
    }

    // ---------- views ----------
    private static VehicleSummary Summary(Vehicle v)
    {
        var (i, a) = (v.Info, v.Assessment);
        return new VehicleSummary(i.Id, i.Name, i.Type, i.Hull, i.Climate, i.Mix, Round(v.Hours),
            a.Status, a.Hi, a.Top, a.TopProb, a.Faulty, v.Failed,
            a.Rul is { } r ? new RulBand(r.Mean, r.Lo, r.Hi) : null, new AnomalySummary(a.Anomaly.Score, a.Anomaly.Alarm),
            a.Health, a.Probs, v.Buffer[^1].ToDictionary());
    }

    public FleetSnapshot Snapshot()
    {
        var vs = _vehicles.Select(Summary).ToArray();
        var counts = new Dictionary<string, int> { ["FMC"] = 0, ["PMC"] = 0, ["NMC"] = 0 };
        foreach (var v in vs) counts[v.Status]++;
        return new FleetSnapshot(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), SimHours, Speed, RandomFaults, counts,
            (counts["FMC"] + 0.5 * counts["PMC"]) / vs.Length, vs);
    }

    /// <summary>Current classifier output for a vehicle, used as evidence by the diagnosis endpoint.</summary>
    public IReadOnlyDictionary<string, double>? Probabilities(string id) => Find(id)?.Assessment.Probs;

    public VehicleDetail? Detail(string id, int n = 240)
    {
        if (Find(id) is not { } v) return null;
        n = Math.Clamp(n, 1, HistoryLength);
        var full = _engine.Assess(Tail(v.Buffer, Sim.Window), explain: true);
        if (v.Failed != null) full.Status = "NMC";
        var trail = new List<HistoryPoint>();
        for (int e = Math.Max(Sim.Window, v.Buffer.Count - n); e <= v.Buffer.Count; e += 4)   // every 4th sample keeps it cheap
        {
            var a = _engine.Assess(v.Buffer.GetRange(e - Sim.Window, Sim.Window));
            trail.Add(new HistoryPoint(e, a.Hi, a.Rul?.Mean, a.Rul?.Lo, a.Rul?.Hi, a.Top, a.Anomaly.Score));
        }
        return new VehicleDetail(Summary(v), full, Tail(v.Buffer, n).Select(s => s.ToDictionary()).ToArray(), [.. trail],
            _cat.VehicleTypes[v.Info.Type], v.Damage.ToDictionary(x => x.Fault, x => x.D));
    }
}
