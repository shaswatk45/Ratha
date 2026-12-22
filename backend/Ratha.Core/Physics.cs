namespace Ratha.Core;

/// <summary>Operating condition of a vehicle at one instant.</summary>
public readonly record struct Condition(double Rpm, double Load, double Amb);

/// <summary>One telemetry snapshot: the health sensors (in HealthSensors order) and the operating condition.</summary>
public sealed record Sample(double[] Health, Condition Cond)
{
    public Dictionary<string, double> ToDictionary()
    {
        var d = new Dictionary<string, double>(Health.Length + 3);
        for (int i = 0; i < Health.Length; i++) d[Physics.HealthSensors[i]] = Health[i];
        d["rpm"] = Cond.Rpm; d["load"] = Cond.Load; d["amb"] = Cond.Amb;
        return d;
    }
}

/// <summary>Physics-of-failure simulator: nominal sensor physics, fault signatures and wear dynamics.</summary>
public static class Physics
{
    // Index of each health sensor in Sample.Health.
    private const int OilT = 0, OilP = 1, CoolT = 2, CoolLvl = 3, Egt = 4, EgtSd = 5, Boost = 6, DpAir = 7,
        VibHi = 8, VibLo = 9, BattV = 10, HydP = 11, TransT = 12, Slip = 13, Fuel = 14, Susp = 15;

    public static readonly string[] HealthSensors =
        ["oil_t", "oil_p", "cool_t", "cool_lvl", "egt", "egt_sd", "boost", "dp_air", "vib_hi", "vib_lo", "batt_v", "hyd_p", "trans_t", "slip", "fuel", "susp"];

    private static readonly double[] Noise = [1.2, 0.08, 1.0, 0.6, 8, 2.5, 0.05, 0.15, 0.18, 0.22, 0.18, 2.5, 1.3, 0.08, 1.6, 0.5];

    private readonly record struct Profile(double Rpm0, double Rpm1, double Load0, double Load1);
    private static readonly Profile Garrison = new(700, 1300, 0.08, 0.32), Road = new(1450, 2000, 0.32, 0.60),
        Cross = new(1650, 2250, 0.52, 0.88), Combat = new(1850, 2400, 0.70, 1.00);

    private static readonly Dictionary<string, (Profile Profile, double Weight)[]> Mixes = new()
    {
        ["patrol"] = [(Garrison, 0.30), (Road, 0.45), (Cross, 0.20), (Combat, 0.05)],
        ["road"] = [(Garrison, 0.25), (Road, 0.60), (Cross, 0.12), (Combat, 0.03)],
        ["cross"] = [(Garrison, 0.15), (Road, 0.25), (Cross, 0.48), (Combat, 0.12)],
        ["combat"] = [(Garrison, 0.10), (Road, 0.20), (Cross, 0.40), (Combat, 0.30)],
    };

    public static Condition SampleCondition(Rng rng, string mix, string climate, double tHours)
    {
        var u = rng.Next();
        var p = Garrison;
        foreach (var (profile, weight) in Mixes.GetValueOrDefault(mix, Mixes["patrol"]))
            if ((u -= weight) <= 0) { p = profile; break; }
        var z = rng.Next();   // couples rpm and load
        var rpm = p.Rpm0 + (p.Rpm1 - p.Rpm0) * (0.7 * z + 0.3 * rng.Next());
        var load = p.Load0 + (p.Load1 - p.Load0) * (0.6 * z + 0.4 * rng.Next());
        double climateMean = climate switch { "desert" => 36, "alpine" => 4, _ => 22 };
        var amb = climateMean + 7 * Math.Sin(tHours / 24 * 2 * Math.PI) + 2.5 * rng.Gauss();
        return new Condition(rpm, load, amb);
    }

    /// <summary>Healthy sensor values as a function of operating condition.</summary>
    private static double[] Nominal(Condition c)
    {
        double r = c.Rpm / 2200, L = c.Load, A = c.Amb;
        return
        [
            84 + 0.28 * (A - 25) + 16 * L + 4 * r,
            2.6 + 2.0 * r - 0.4 * L,
            80 + 0.32 * (A - 25) + 11 * L,
            97,
            330 + 260 * L + 40 * r,
            16 + 6 * L,
            0.15 + 2.1 * L * r,
            1.2 + 3.0 * r * r,
            1.1 + 0.9 * r,
            1.4 + 1.2 * L + 0.4 * r,
            21.6 + 0.03 * (A - 25),
            182 + 6 * L,
            76 + 0.22 * (A - 25) + 15 * L,
            0.5 + 0.3 * L,
            6 + 72 * L * r,
            2.2 + 1.0 * L,
        ];
    }

    /// <summary>Adds the effect of a fault at damage d (0 = none, 1 = functional failure) to the sensor values.</summary>
    private static void ApplySignature(string fault, double d, Condition c, double[] y)
    {
        double r = c.Rpm / 2200, L = c.Load;
        double P(double e) => Math.Pow(d, e);
        switch (fault)
        {
            case "BRG": y[VibHi] += 5.5 * P(1.5); y[OilT] += 7 * d * d; y[OilP] -= 1.1 * P(1.8); y[VibLo] += 0.6 * d; break;
            case "COOL": y[CoolT] += (14 + 12 * L) * P(1.6); y[CoolLvl] -= 30 * P(1.2); y[OilT] += 5 * d * d; break;
            case "INJ": y[EgtSd] += 55 * P(1.3); y[Fuel] += 9 * d * L; y[Egt] += 20 * d; y[VibLo] += 0.7 * P(1.5); break;
            case "AIRF": y[DpAir] += 5.5 * P(1.5) * (r * r + 0.3); y[Boost] -= 0.35 * d * d * L; y[Egt] += 40 * P(1.5); y[Fuel] += 3 * d; break;
            case "TURBO": y[Boost] -= 0.8 * P(1.4) * L; y[Egt] += 55 * P(1.5); y[VibHi] += 1.8 * d * d; y[OilT] += 3 * d; y[Fuel] += 4 * d; break;
            case "BATT": y[BattV] -= 4.0 * P(1.6) * (1 + 0.01 * Math.Max(0, 20 - c.Amb)); break;
            case "HYD": y[HydP] -= 50 * P(1.4); y[VibLo] += 0.3 * d; break;
            case "TRANS": y[TransT] += (10 + 18 * L) * P(1.5); y[Slip] += 5 * P(1.8); y[VibLo] += 1.0 * d; break;
            case "SUSP": y[Susp] += 16 * P(1.3); y[VibLo] += 2.2 * P(1.2); break;
        }
    }

    public static Sample ReadSensors(Condition cond, IEnumerable<(string Fault, double D)> damage, Rng rng)
    {
        var y = Nominal(cond);
        foreach (var (fault, d) in damage) if (d > 0) ApplySignature(fault, Math.Min(d, 1.15), cond, y);
        for (int i = 0; i < y.Length; i++) y[i] += Noise[i] * rng.Gauss();
        y[CoolLvl] = Math.Min(100, y[CoolLvl]);
        y[Slip] = Math.Max(0, y[Slip]);
        return new Sample(y, cond);
    }

    /// <summary>Convex, load-accelerated wear: dd/dt = r · (0.35 + 0.65·load) · (1 + 2.5·d) · ε.</summary>
    public static double StepDamage(double d, double rate, Condition cond, Rng rng)
    {
        var eps = Math.Exp(0.12 * rng.Gauss());
        return d + rate * (0.35 + 0.65 * cond.Load) * (1 + 2.5 * d) * Sim.DtHours * eps;
    }

    public static double RandomRate(Rng rng) => rng.Range(0.0012, 0.0042);
}
