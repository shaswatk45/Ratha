using System.Text.RegularExpressions;

namespace Ratha.Core;

public sealed record RankedFault(string Id, double P);
public sealed record RankedTest(WorkshopTest Test, double Gain, double PPos, double PerMin);
public sealed record ParsedSymptom(string Id, bool Present, string Phrase);

/// <summary>
/// Bayesian fault diagnosis under a single-fault assumption:
///   P(f | E) ∝ P(f) · Π P(e | f) · L_ml(f)^w
/// The next test is the one with the largest expected drop in entropy per minute of work.
/// </summary>
public sealed partial class Diagnoser(Catalog cat, IReadOnlyDictionary<string, double>? ml = null, double mlWeight = 0.8)
{
    private readonly string[] _faults = [.. cat.Priors.Keys];
    private readonly Dictionary<string, bool> _evidence = [];

    private double Lik(IObservation o, string fault) => o.Lik.TryGetValue(fault, out var v) ? v : cat.Leak;

    /// <summary>Records a yes/no observation; ids that are not a known symptom or test are ignored.</summary>
    public void Observe(string id, bool value)
    {
        if (cat.ObservationById.ContainsKey(id)) _evidence[id] = value;
    }

    private double[] Posterior()
    {
        var post = new double[_faults.Length];
        double mlSum = ml == null ? 0 : _faults.Sum(f => ml.GetValueOrDefault(f));
        if (mlSum == 0) mlSum = 1;
        for (int i = 0; i < _faults.Length; i++)
        {
            var p = cat.Priors[_faults[i]];
            foreach (var (id, value) in _evidence)
            {
                var l = Lik(cat.ObservationById[id], _faults[i]);
                p *= value ? l : 1 - l;
            }
            if (ml != null) p *= Math.Pow(ml.GetValueOrDefault(_faults[i]) / mlSum + 0.02, mlWeight);
            post[i] = p;
        }
        return Normalise(post);
    }

    private static double[] Normalise(double[] p)
    {
        var z = p.Sum();
        if (z == 0) z = 1;
        for (int i = 0; i < p.Length; i++) p[i] /= z;
        return p;
    }

    private static double Entropy(double[] p)
    {
        double h = 0;
        foreach (var v in p) if (v > 1e-12) h -= v * Math.Log2(v);
        return h;
    }

    public RankedFault[] Ranked()
    {
        var p = Posterior();
        return _faults.Select((f, i) => new RankedFault(f, p[i])).OrderByDescending(r => r.P).ToArray();
    }

    /// <summary>Expected information gain (bits) of a yes/no observation, and the chance it is positive.</summary>
    private (double Gain, double PPos) InformationGain(IObservation o, double[] post)
    {
        double pPos = 0;
        for (int i = 0; i < _faults.Length; i++) pPos += post[i] * Lik(o, _faults[i]);
        double After(bool positive) => Entropy(Normalise(
            _faults.Select((f, i) => post[i] * (positive ? Lik(o, f) : 1 - Lik(o, f))).ToArray()));
        var gain = Entropy(post) - (pPos * After(true) + (1 - pPos) * After(false));
        return (Math.Max(0, gain), pPos);
    }

    /// <summary>Tests not yet done, best first, by information gained per minute.</summary>
    public RankedTest[] RankTests()
    {
        var post = Posterior();
        return cat.Tests.Where(t => !_evidence.ContainsKey(t.Id)).Select(t =>
        {
            var (gain, pPos) = InformationGain(t, post);
            return new RankedTest(t, gain, pPos, gain / t.Mins);
        }).OrderByDescending(t => t.PerMin).ToArray();
    }

    /// <summary>The unanswered symptom question that would help most.</summary>
    public Symptom? BestQuestion()
    {
        var post = Posterior();
        return cat.Symptoms.Where(s => !_evidence.ContainsKey(s.Id)).MaxBy(s => InformationGain(s, post).Gain);
    }

    // ---------- free text → symptom evidence ----------
    [GeneratedRegex(@"\b(no|not|without|never|isn't|isnt|doesn't|doesnt|don't|dont|none|zero)\b")] private static partial Regex Negation();
    [GeneratedRegex(@"[^a-z0-9'\s,.;-]")] private static partial Regex Junk();
    [GeneratedRegex(@"\s+")] private static partial Regex Spaces();
    [GeneratedRegex("[,.;]| but | and ")] private static partial Regex ClauseBreak();

    /// <summary>Finds known symptoms in a crew complaint. A negation counts only inside its own clause.</summary>
    public static List<ParsedSymptom> ParseSymptoms(Catalog cat, string text)
    {
        var t = " " + Spaces().Replace(Junk().Replace(text.ToLowerInvariant(), " "), " ") + " ";
        var found = new List<ParsedSymptom>();
        foreach (var s in cat.Symptoms)
            foreach (var w in s.Words)
            {
                int i = t.IndexOf(w, StringComparison.Ordinal);
                if (i < 0) continue;
                var clause = ClauseBreak().Split(t[Math.Max(0, i - 28)..i])[^1];
                found.Add(new ParsedSymptom(s.Id, !Negation().IsMatch(clause), w));
                break;
            }
        return found;
    }
}
