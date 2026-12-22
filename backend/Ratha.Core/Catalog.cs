using System.Text.Json;

namespace Ratha.Core;

public sealed record Component(string Id, string Name);
public sealed record Sensor(string Id, string Name, string? Comp, bool Op = false);
public sealed record Fault(string Id, string Name, string? Comp, string? Proc);
public sealed record FleetEntry(string Id, string Type, string Name, string Hull, string Climate, string Mix);

/// <summary>Something that can be observed: a symptom or a workshop test. Lik = P(positive | fault).</summary>
public interface IObservation { string Id { get; } Dictionary<string, double> Lik { get; } }
public sealed record Symptom(string Id, string Label, string Icon, string[] Words, Dictionary<string, double> Lik) : IObservation;
public sealed record WorkshopTest(string Id, string Name, double Mins, string Comp, string Pos, string Neg, string Tool, Dictionary<string, double> Lik) : IObservation;

/// <summary>Domain catalogue and diagnostic knowledge, loaded from kb.json (exported from shared/*.js).</summary>
public sealed class Catalog
{
    public required Dictionary<string, JsonElement> VehicleTypes { get; init; }
    public required Component[] Components { get; init; }
    public required Sensor[] Sensors { get; init; }
    public required Fault[] Faults { get; init; }
    public required FleetEntry[] Fleet { get; init; }
    public required double Leak { get; init; }
    public required Dictionary<string, double> Priors { get; init; }
    public required Symptom[] Symptoms { get; init; }
    public required WorkshopTest[] Tests { get; init; }

    public Dictionary<string, Fault> FaultById { get; } = [];
    public Dictionary<string, IObservation> ObservationById { get; } = [];

    public static Catalog Load(string file)
    {
        var c = JsonSerializer.Deserialize<Catalog>(File.ReadAllText(file), Json.Options)
                ?? throw new InvalidDataException("empty catalogue: " + file);
        foreach (var f in c.Faults) c.FaultById[f.Id] = f;
        foreach (var s in c.Symptoms) c.ObservationById[s.Id] = s;
        foreach (var t in c.Tests) c.ObservationById[t.Id] = t;
        if (!c.Sensors.Where(s => !s.Op).Select(s => s.Id).SequenceEqual(Physics.HealthSensors))
            throw new InvalidDataException("kb.json health sensors do not match the order in Physics.HealthSensors");
        return c;
    }
}

public static class Sim
{
    public const double DtHours = 0.5;   // engine-hours per sample
    public const int Window = 24;        // samples per feature window (12 engine-hours)
    public const double RulCap = 300;    // hours; RUL targets are capped
}

public static class Json
{
    public static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web);
}
