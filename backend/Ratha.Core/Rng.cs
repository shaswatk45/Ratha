namespace Ratha.Core;

/// <summary>Seeded mulberry32 generator. Produces the same sequence as makeRng() in shared/sim.js.</summary>
public sealed class Rng(uint seed)
{
    private uint _a = seed;
    private double? _spare;

    public double Next()
    {
        unchecked
        {
            _a += 0x6D2B79F5;
            uint t = (_a ^ (_a >> 15)) * (1 | _a);
            t = (t + (t ^ (t >> 7)) * (61 | t)) ^ t;
            return (t ^ (t >> 14)) / 4294967296.0;
        }
    }

    /// <summary>Standard normal sample (Marsaglia polar method).</summary>
    public double Gauss()
    {
        if (_spare is { } spare) { _spare = null; return spare; }
        double u, v, s;
        do { u = Next() * 2 - 1; v = Next() * 2 - 1; s = u * u + v * v; } while (s >= 1 || s == 0);
        var m = Math.Sqrt(-2 * Math.Log(s) / s);
        _spare = v * m;
        return u * m;
    }

    public double Range(double lo, double hi) => lo + (hi - lo) * Next();
    public T Pick<T>(IReadOnlyList<T> items) => items[(int)Math.Floor(Next() * items.Count)];
}
