using System.Text;
using System.Text.Json;
using Anthropic;
using Anthropic.Exceptions;
using Anthropic.Models.Beta.Messages;
using Ratha.Core;

namespace Ratha.Server;

public sealed record CopilotAnswer(string Answer, string Source, string? Model = null);

/// <summary>
/// "Ask RATHA": answers a technician's question about a vehicle from its live AI assessment and the maintenance procedures.
/// With Claude credentials (ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN, or RATHA_LLM=1 after `ant auth login`) Claude writes the
/// answer from those facts. Without them, or without internet, the answer is composed here, so a demo never depends on it.
/// </summary>
public sealed class Copilot
{
    private const string ModelId = "claude-opus-5-6";
    private const string Rules = """
        You are RATHA, a maintenance copilot for a fictional training fleet of defence vehicles (ATLAS 8x8 APC, BASTION MBT, MULE 4x4 truck).
        Answer the technician's question using ONLY the facts or numbered manual passages provided. Cite passages inline as [1], [2] when there are any.
        If they do not contain the answer, say so plainly and suggest which procedure or test to consult.
        Always surface any WARNING or CAUTION that applies. Be concise: short steps or 2 to 5 sentences, plain text, no preamble.
        """;

    private readonly Catalog _cat;
    private readonly Dictionary<string, JsonElement> _procedures;
    private readonly Lazy<AnthropicClient> _client = new(() => new AnthropicClient { Timeout = TimeSpan.FromSeconds(40), MaxRetries = 1 });

    public static bool Enabled =>
        !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("ANTHROPIC_API_KEY")) ||
        !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("ANTHROPIC_AUTH_TOKEN")) ||
        Environment.GetEnvironmentVariable("RATHA_LLM") == "1";

    public Copilot(Catalog catalog, string kbFile)
    {
        _cat = catalog;
        using var doc = JsonDocument.Parse(File.ReadAllText(kbFile));
        _procedures = doc.RootElement.GetProperty("procedures").EnumerateArray().ToDictionary(p => p.GetProperty("id").GetString()!, p => p.Clone());
    }

    // ---------- Claude ----------
    /// <summary>One grounded question; null when Claude is not configured, cannot be reached or declines.</summary>
    public async Task<CopilotAnswer?> AskClaude(string question, string facts, CancellationToken stop)
    {
        if (!Enabled) return null;
        try
        {
            var res = await _client.Value.Beta.Messages.Create(new MessageCreateParams
            {
                Model = ModelId,
                MaxTokens = 4000,
                System = Rules,
                OutputConfig = new BetaOutputConfig { Effort = Effort.Low },
                Betas = ["server-side-fallback-2026-07-01"],   // a declined question is retried on the recommended fallback model
                Fallbacks = new Default(),
                Messages = [new BetaUserMessageParam { Content = $"{facts}\n\nQuestion: {(question.Length > 1000 ? question[..1000] : question)}" }],
            }, stop);
            if (res.StopReason == "refusal") return null;
            var text = new StringBuilder();
            foreach (var block in res.Content) if (block.TryPickText(out var t)) text.Append(t.Text);
            return text.Length == 0 ? null : new CopilotAnswer(text.ToString().Trim(), "claude", res.Model);
        }
        catch (Exception e) when (e is AnthropicException or HttpRequestException || (e is OperationCanceledException && !stop.IsCancellationRequested))
        {
            Console.WriteLine($"Copilot: Claude not available ({e.GetType().Name}), answering offline.");
            return null;
        }
    }

    // ---------- facts from the live fleet ----------
    public string Facts(FleetSnapshot fleet, VehicleDetail v)
    {
        var (s, a) = (v.Summary, v.Assessment);
        var b = new StringBuilder();
        b.AppendLine($"Fleet: {fleet.Vehicles.Length} vehicles, readiness {Pct(fleet.Readiness)}. Not fully capable: {string.Join(", ", fleet.Vehicles.Where(x => x.Status != "FMC").Select(x => $"{x.Name} ({x.Status}, {_cat.FaultById[x.Top].Name})"))}.");
        b.AppendLine($"Selected vehicle: {s.Name}, type {s.Type}, {s.Hours:0} engine hours, status {s.Status}, health {Pct(s.Hi)}, anomaly score {a.Anomaly.Score:0.0} times the alarm threshold.");
        b.AppendLine("Fault probabilities: " + string.Join(", ", a.Probs.OrderByDescending(p => p.Value).Take(4).Select(p => $"{_cat.FaultById[p.Key].Name} {Pct(p.Value)}")) + ".");
        if (a.Rul is { } r) b.AppendLine($"Remaining useful life: {r.Mean:0} h, 90% band {r.Lo:0} to {r.Hi:0} h.");
        b.AppendLine("Sensors furthest from normal (standard deviations): " + string.Join(", ", Furthest(a, 5)) + ".");
        if (Procedure(a) is { } p)
        {
            b.AppendLine($"Matching procedure {Text(p, "id")}, {Text(p, "title")}, {p.GetProperty("mins").GetDouble():0} min:");
            int n = 1;
            foreach (var step in p.GetProperty("steps").EnumerateArray())
                b.AppendLine($"{n++}. {Text(step, "t")}" + Extra(step, "warn", "WARNING") + Extra(step, "caution", "CAUTION") + Extra(step, "spec", "Spec"));
        }
        return b.ToString();
    }

    private static string Pct(double v) => $"{v * 100:0}%";
    private static string Text(JsonElement e, string key) => e.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString()! : "";
    private static string Extra(JsonElement step, string key, string label) => Text(step, key) is { Length: > 0 } t ? $" [{label}: {t}]" : "";
    private JsonElement? Procedure(Assessment a) => a.Faulty && _cat.FaultById[a.Top].Proc is { } id && _procedures.TryGetValue(id, out var p) ? p : null;
    private IEnumerable<string> Furthest(Assessment a, int n) =>
        a.MeanZ.OrderByDescending(z => Math.Abs(z.Value)).Take(n).Select(z => $"{_cat.Sensors.First(s => s.Id == z.Key).Name} {z.Value:+0.0;-0.0}");

    // ---------- offline answer ----------
    /// <summary>Answers the usual questions (why, how to fix, how long, is it safe, which vehicle) from the same facts.</summary>
    public CopilotAnswer Compose(string question, FleetSnapshot fleet, VehicleDetail v)
    {
        var (s, a) = (v.Summary, v.Assessment);
        var q = question.ToLowerInvariant();
        bool Has(params string[] words) => words.Any(q.Contains);
        CopilotAnswer Say(string text) => new(text, "offline");
        var proc = Procedure(a);
        var fault = _cat.FaultById[a.Top];

        if (Has("which vehicle", "worst", "priority", "first", "fleet"))
        {
            var bad = fleet.Vehicles.Where(x => x.Status != "FMC").OrderBy(x => x.Hi).Take(3).ToArray();
            return Say(bad.Length == 0 ? $"All {fleet.Vehicles.Length} vehicles are fully mission capable."
                : $"Fleet readiness is {Pct(fleet.Readiness)}. Start with {bad[0].Name}: {_cat.FaultById[bad[0].Top].Name}, health {Pct(bad[0].Hi)}{(bad[0].Rul is { } r0 ? $", about {r0.Mean:0} h of life left" : "")}."
                  + (bad.Length > 1 ? " Then " + string.Join(" and ", bad.Skip(1).Select(x => $"{x.Name} ({_cat.FaultById[x.Top].Name})")) + "." : ""));
        }
        if (!a.Faulty)
            return Say($"{s.Name} is {s.Status} with health {Pct(s.Hi)}. The AI sees no developing fault. Furthest from normal: {string.Join(", ", Furthest(a, 2))} standard deviations.");
        if (Has("how long", "life", "rul", "when", "last"))
            return Say(a.Rul is { } r ? $"The AI expects about {r.Mean:0} engine hours before {fault.Name} becomes a functional failure (90% band {r.Lo:0} to {r.Hi:0} h)." : "No remaining-life estimate is available.");
        if (proc is { } p && Has("safe", "warning", "danger", "careful", "caution"))
        {
            var notes = p.GetProperty("steps").EnumerateArray().SelectMany(x => new[] { Text(x, "warn"), Text(x, "caution") }).Where(t => t != "").Take(3).ToArray();
            return Say(notes.Length == 0 ? $"Procedure {Text(p, "id")} lists no special hazards. Follow the general safety procedure P-SAFE-00 first." : $"Before {Text(p, "id")}: " + string.Join(" ", notes));
        }
        if (proc is { } fix && Has("how do", "how to", "fix", "repair", "replace", "steps", "procedure"))
            return Say($"Use {Text(fix, "id")}, {Text(fix, "title")} ({fix.GetProperty("mins").GetDouble():0} min). " +
                string.Join(" ", fix.GetProperty("steps").EnumerateArray().Take(4).Select((x, i) => $"{i + 1}. {Text(x, "t")}")) + " Open the maintenance bay for the full guided procedure.");
        return Say($"{s.Name} is {s.Status}. The AI is {Pct(a.TopProb)} sure of {fault.Name}. The strongest evidence is {string.Join(", ", Furthest(a, 3))} standard deviations from normal."
            + (a.Rul is { } life ? $" About {life.Mean:0} engine hours of life remain." : "") + (fault.Proc != null ? $" Repair with {fault.Proc}." : ""));
    }
}
