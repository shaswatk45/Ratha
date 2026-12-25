using System.Text.Json;

namespace Ratha.Core;

// ---------- trained model bundle (public/models/pdm.json, written by ml/train.mjs) ----------
public sealed record NetData(int[] Sizes, double[][] W, double[][] B);
public sealed record BaselineData(Dictionary<string, double[]> Coef, Dictionary<string, double> Sd);
public sealed record ScalerData(double[] Mean, double[] Std);
public sealed record RulData(NetData[] Nets, double YScale, double SigmaScale, double SigmaFloor);
public sealed record AnomalyData(double[] Mean, double[][] InvCov, double Thr);
public sealed record ModelBundle(string TrainedAt, BaselineData Baseline, ScalerData Scaler, NetData Classifier, RulData Rul, AnomalyData Anomaly, JsonElement Metrics);

// ---------- results ----------
public sealed record RulEstimate(double Mean, double Sigma, double Lo, double Hi, double[] Members);
public sealed record AnomalyResult(double D2, double Thr, double Score, bool Alarm, Dictionary<string, double> Contrib);
public sealed record Attribution(double Mean, double Trend, double Total);

public sealed class Assessment
{
    public required Dictionary<string, double> Probs { get; init; }
    public required string Top { get; init; }
    public required double TopProb { get; init; }
    public required bool Faulty { get; init; }
    public RulEstimate? Rul { get; set; }
    public required AnomalyResult Anomaly { get; init; }
    public required Dictionary<string, double> Health { get; init; }
    public required double Hi { get; set; }
    public required string Status { get; set; }
    public required Dictionary<string, double> MeanZ { get; init; }
    public Dictionary<string, Attribution>? Explain { get; init; }
}

/// <summary>
/// Predictive-maintenance inference: a telemetry window in; anomaly score, fault probabilities,
/// remaining useful life with a 90% band, component health and readiness out.
/// </summary>
public sealed class PdmEngine
{
    private readonly Catalog _cat;
    private readonly string?[] _sensorComp;
    private readonly double[][] _coef;
    private readonly double[] _sd;

    public ModelBundle Bundle { get; }

    public PdmEngine(ModelBundle bundle, Catalog catalog)
    {
        Bundle = bundle;
        _cat = catalog;
        _coef = Physics.HealthSensors.Select(s => bundle.Baseline.Coef[s]).ToArray();
        _sd = Physics.HealthSensors.Select(s => bundle.Baseline.Sd[s]).ToArray();
        var comp = catalog.Sensors.ToDictionary(s => s.Id, s => s.Comp);
        _sensorComp = Physics.HealthSensors.Select(s => comp[s]).ToArray();
    }

    public static PdmEngine Load(string file, Catalog catalog) =>
        new(JsonSerializer.Deserialize<ModelBundle>(File.ReadAllText(file), Json.Options)
            ?? throw new InvalidDataException("empty model bundle: " + file), catalog);

    // ---------- neural network ----------
    /// <summary>Forward pass of a multilayer perceptron: ReLU hidden layers, linear output.</summary>
    private static double[] Forward(NetData net, double[] x)
    {
        var a = x;
        int layers = net.Sizes.Length - 1;
        for (int l = 0; l < layers; l++)
        {
            int nIn = net.Sizes[l], nOut = net.Sizes[l + 1];
            double[] w = net.W[l], b = net.B[l], z = new double[nOut];
            for (int o = 0; o < nOut; o++)
            {
                double s = b[o];
                int off = o * nIn;
                for (int i = 0; i < nIn; i++) s += w[off + i] * a[i];
                z[o] = l < layers - 1 ? Math.Max(0, s) : s;
            }
            a = z;
        }
        return a;
    }

    private static double[] Softmax(double[] z)
    {
        var max = z.Max();
        var e = z.Select(v => Math.Exp(v - max)).ToArray();
        var sum = e.Sum();
        return e.Select(v => v / sum).ToArray();
    }

    // ---------- features ----------
    /// <summary>How many standard deviations each sensor is from its healthy value at this operating condition.</summary>
    private double[] ResidualZ(Sample s)
    {
        double r = s.Cond.Rpm / 2200, L = s.Cond.Load, A = s.Cond.Amb / 40;
        ReadOnlySpan<double> phi = [1, r, L, A, L * L, r * r, L * r];
        var z = new double[_sd.Length];
        for (int i = 0; i < z.Length; i++)
        {
            double f = 0;
            for (int k = 0; k < phi.Length; k++) f += _coef[i][k] * phi[k];
            z[i] = (s.Health[i] - f) / _sd[i];
        }
        return z;
    }

    /// <summary>Mean residual and residual trend (per 10 engine-hours) of each sensor over the window.</summary>
    private (double[] X, double[] MeanZ) WindowFeatures(IReadOnlyList<Sample> win)
    {
        int S = _sd.Length, n = win.Count;
        var Z = win.Select(ResidualZ).ToArray();
        double tMean = (n - 1) / 2.0, tVar = 0;
        for (int k = 0; k < n; k++) tVar += (k - tMean) * (k - tMean);
        var x = new double[2 * S];
        var meanZ = new double[S];
        for (int i = 0; i < S; i++)
        {
            double m = 0, cov = 0;
            for (int k = 0; k < n; k++) m += Z[k][i];
            m /= n;
            for (int k = 0; k < n; k++) cov += (k - tMean) * (Z[k][i] - m);
            meanZ[i] = x[i] = m;
            x[S + i] = tVar > 0 ? cov / tVar * (10 / Sim.DtHours) : 0;
        }
        return (x, meanZ);
    }

    /// <summary>The same window with one sensor moved by `sd` standard deviations: "what would the AI say if…".</summary>
    public (List<Sample> Window, double Delta) Shift(IEnumerable<Sample> win, string sensor, double sd)
    {
        int i = Array.IndexOf(Physics.HealthSensors, sensor);
        if (i < 0) throw new ArgumentException("unknown sensor " + sensor);
        var delta = sd * _sd[i];
        return (win.Select(s => { var h = (double[])s.Health.Clone(); h[i] += delta; return s with { Health = h }; }).ToList(), delta);
    }

    // ---------- models ----------
    /// <summary>Squared Mahalanobis distance of the mean residual from healthy behaviour, split per sensor.</summary>
    private AnomalyResult DetectAnomaly(double[] meanZ)
    {
        var (mean, inv, thr) = Bundle.Anomaly;
        var diff = meanZ.Select((v, i) => v - mean[i]).ToArray();
        double d2 = 0;
        var contrib = new Dictionary<string, double>(diff.Length);
        for (int i = 0; i < diff.Length; i++)
        {
            double s = 0;
            for (int j = 0; j < diff.Length; j++) s += inv[i][j] * diff[j];
            contrib[Physics.HealthSensors[i]] = diff[i] * s;
            d2 += diff[i] * s;
        }
        return new AnomalyResult(d2, thr, d2 / thr, d2 > thr, contrib);
    }

    /// <summary>Remaining useful life from the network ensemble; the ensemble spread gives the 90% band.</summary>
    private RulEstimate EstimateRul(double[] xs)
    {
        var r = Bundle.Rul;
        var preds = r.Nets.Select(n => Math.Max(0, Forward(n, xs)[0] * r.YScale)).ToArray();
        var mean = preds.Sum() / preds.Length;
        var spread = Math.Sqrt(preds.Sum(p => (p - mean) * (p - mean)) / preds.Length);
        var sigma = Math.Sqrt(Math.Pow(r.SigmaScale * spread, 2) + r.SigmaFloor * r.SigmaFloor);
        var m = Math.Min(Sim.RulCap, mean);
        return new RulEstimate(m, sigma, Math.Max(0, m - 1.645 * sigma), Math.Min(Sim.RulCap * 1.2, m + 1.645 * sigma), preds);
    }

    /// <summary>Input × gradient attribution of class k, by finite differences.</summary>
    private Dictionary<string, Attribution> ExplainClass(double[] xs, int k)
    {
        const double h = 1e-3;
        var b = Forward(Bundle.Classifier, xs)[k];
        var attr = new double[xs.Length];
        for (int i = 0; i < xs.Length; i++)
        {
            var xp = (double[])xs.Clone();
            xp[i] += h;
            attr[i] = (Forward(Bundle.Classifier, xp)[k] - b) / h * xs[i];
        }
        var res = new Dictionary<string, Attribution>();
        int S = Physics.HealthSensors.Length;
        for (int i = 0; i < S; i++) res[Physics.HealthSensors[i]] = new Attribution(attr[i], attr[S + i], attr[i] + attr[S + i]);
        return res;
    }

    /// <summary>Full assessment of a telemetry window (oldest sample first).</summary>
    public Assessment Assess(IReadOnlyList<Sample> win, bool explain = false)
    {
        var (x, meanZ) = WindowFeatures(win);
        var xs = x.Select((v, i) => (v - Bundle.Scaler.Mean[i]) / Bundle.Scaler.Std[i]).ToArray();
        var anomaly = DetectAnomaly(meanZ);
        var probs = Softmax(Forward(Bundle.Classifier, xs));
        int top = 0;
        for (int i = 0; i < probs.Length; i++) if (probs[i] > probs[top]) top = i;
        bool faulty = top != 0 && probs[top] > 0.4;   // class 0 is "no fault"
        var rul = faulty ? EstimateRul(xs) : null;

        var health = new Dictionary<string, double>();
        foreach (var c in _cat.Components)
        {
            double h = 1;
            for (int i = 0; i < _cat.Faults.Length; i++)
            {
                if (_cat.Faults[i].Comp != c.Id) continue;
                var severity = i == top && rul != null ? Math.Min(1, Math.Max(0.25, 1 - rul.Mean / Sim.RulCap)) : 0.45;
                h = Math.Min(h, 1 - probs[i] * severity);
            }
            if (anomaly.Alarm)
            {
                double a = 0;
                for (int i = 0; i < _sensorComp.Length; i++)
                    if (_sensorComp[i] == c.Id) a += Math.Max(0, anomaly.Contrib[Physics.HealthSensors[i]]);
                h = Math.Min(h, 1 / (1 + a / (anomaly.Thr * 6)));   // graded: 6x the threshold gives 0.5
            }
            health[c.Id] = Math.Clamp(h, 0, 1);
        }
        var hi = health.Values.Min();
        var status = hi < 0.3 || rul?.Mean < 40 ? "NMC" : hi < 0.75 || anomaly.Alarm ? "PMC" : "FMC";

        var probById = new Dictionary<string, double>();
        for (int i = 0; i < probs.Length; i++) probById[_cat.Faults[i].Id] = probs[i];
        var zById = new Dictionary<string, double>();
        for (int i = 0; i < meanZ.Length; i++) zById[Physics.HealthSensors[i]] = meanZ[i];

        return new Assessment
        {
            Probs = probById, Top = _cat.Faults[top].Id, TopProb = probs[top], Faulty = faulty, Rul = rul, Anomaly = anomaly,
            Health = health, Hi = hi, Status = status, MeanZ = zById, Explain = explain ? ExplainClass(xs, top) : null,
        };
    }
}
