// Shared by every surface of the command base (ported from src/three/surfaces.js).
// Formulas use the base plan's coordinates, where z points the other way than in Unity: Plan() converts.
#ifndef RATHA_BASE
#define RATHA_BASE
#include "UnityCG.cginc"
#include "UnityPBSLighting.cginc"

sampler2D _Grunge, _Nrm; samplerCUBE _Env;                 // noise fields, prefiltered surroundings
half4 _Amb[6];                                              // light from +x -x +y -y +z -z (plan axes)
float4 _Pool; float _BaseTime, _Night; half _EnvPower;
half4 _FogC;                                                // colour, density
half3 _Rim;
float4 _LampP, _LampD; half4 _LampC;                        // headlamps of the vehicle being driven (plan)
float4 _Scan;                                               // inspection drone: x, height, z, on

float3 Plan(float3 p) { return float3(p.x, p.y, -p.z); }
float InStep(float edge, float x) { return step(edge, x); }

// ---------- sun, sky and lamps ----------
float Indoors(float3 w) { return step(abs(w.x), 48.08) * step(abs(w.z), 30.08) * step(w.y, 18.02); }

/// Sunlight reaching a point: through the roof lights inside the hall, past the building outside. Exact and soft-edged.
float SunAt(float3 w)
{
    if (Indoors(w) > 0.5)
    {
        float k = 18.0 - w.y, s = 0.04 + 0.016 * k; float2 q = w.xz - float2(-0.38, 0.30) * k; float x = abs(frac((q.x + 8.0) / 16.0) * 16.0 - 8.0);
        return (1.0 - smoothstep(2.5 - s, 2.5 + s, x)) * step(abs(q.x), 40.0) * smoothstep(-27.0 - s, -27.0 + s, q.y) * (1.0 - smoothstep(14.0 - s, 14.0 + s, q.y))
            * lerp(0.35, 1.0, smoothstep(0.0, 0.10 + s, abs(frac(q.y / 2.6) - 0.5) * 2.6));
    }
    float3 i = 1.0 / float3(0.38, 1.0, -0.30), a = (float3(-48.0, 0.0, -30.0) - w) * i, b = (float3(48.0, 18.0, 30.0) - w) * i, n = min(a, b), f = max(a, b);
    float e = min(min(f.x, f.y), f.z);
    return max(max(n.x, n.y), n.z) < e && e > 0.0 ? 0.0 : 1.0;
}
float SkyAt(float3 w)
{
    float day = 1.0 - _Night, near = smoothstep(-2.0, 30.0, w.z) * (1.0 - smoothstep(18.0, 40.0, abs(w.x)));
    return lerp(lerp(0.10, 1.9, day), 1.0 + 0.7 * near * day, Indoors(w));
}
/// Pools of light under the lamp posts of the yard, one every 40 m, at night.
half3 FloodAt(float3 w, float up)
{
    float2 q = frac((w.xz + float2(20.0, 30.0)) / 40.0) * 40.0 - 20.0;
    float on = (1.0 - Indoors(w)) * step(abs(w.x), 121.0) * step(31.0, w.z) * step(w.z, 189.0);
    return half3(1.0, 0.76, 0.42) * _Night * on * (0.35 + 0.65 * up) * 2.4 * exp(-dot(q, q) / 90.0);
}
float Caustic(float2 p)
{
    float a = tex2D(_Grunge, p * 0.21 + _BaseTime * float2(0.021, 0.013)).a, b = tex2D(_Grunge, p * 0.27 - _BaseTime * float2(0.015, 0.022) + 0.37).a;
    a = exp(-7.0 * a); b = exp(-7.0 * b);
    return 3.2 * min(a, b) * (0.35 + a + b);
}
float PoolDistance(float2 p) { float2 c = 0.5 * (_Pool.xy + _Pool.zw), h = 0.5 * (_Pool.zw - _Pool.xy); return length(max(abs(p - c) - h, 0.0)); }

// ---------- surface and lighting ----------
struct SurfaceOutputRatha
{
    fixed3 Albedo; fixed3 Normal; half3 Emission; fixed Alpha;
    float3 N, W;            // shading normal (world), position (plan)
    half Rough, Metal, AO;
    half4 Mirror;           // colour and strength of a planar reflection
};

inline void LightingRatha_GI(SurfaceOutputRatha s, UnityGIInput data, inout UnityGI gi) { gi = UnityGlobalIllumination(data, 1, s.Normal); }

half3 Ambient(float3 n)
{
    float3 q = n * n;
    return q.x * (n.x > 0 ? _Amb[0].rgb : _Amb[1].rgb) + q.y * (n.y > 0 ? _Amb[2].rgb : _Amb[3].rgb) + q.z * (n.z > 0 ? _Amb[4].rgb : _Amb[5].rgb);
}

inline half4 LightingRatha(SurfaceOutputRatha s, half3 viewDir, UnityGI gi)
{
    float3 n = normalize(s.N), v = viewDir, l = gi.light.dir, h = normalize(l + v);
    float nl = saturate(dot(n, l)), nv = saturate(dot(n, v)) + 1e-4, nh = saturate(dot(n, h)), lh = saturate(dot(l, h));
    float r = clamp(s.Rough, 0.04, 1.0), a = max(r * r, 0.002), a2 = a * a;
    half3 diffuse = s.Albedo * (1 - s.Metal), f0 = lerp((half3)0.04, s.Albedo, s.Metal);

    float sun = SunAt(s.W + float3(0, 0.02, 0)), sky = SkyAt(s.W);
    float d = a2 / (UNITY_PI * pow(nh * nh * (a2 - 1) + 1, 2) + 1e-7), vis = 0.5 / (nl * (nv * (1 - a) + a) + nv * (nl * (1 - a) + a) + 1e-5);
    half3 f = f0 + (1 - f0) * pow(1 - lh, 5);
    half3 c = (diffuse * lerp(0.6, 1.0, s.AO) + min(d * vis, 60) * f * UNITY_PI * s.AO) * gi.light.color * (nl * sun);

    // surroundings: soft light by direction, and a blurred reflection
    half4 k = r * half4(-1, -0.0275, -0.572, 0.022) + half4(1, 0.0425, 1.04, -0.04); half a004 = min(k.x * k.x, exp2(-9.28 * nv)) * k.x + k.y;
    half2 ab = half2(-1.04, 1.04) * a004 + k.zw;
    c += diffuse * (Ambient(Plan(n)) * (_EnvPower * sky * s.AO) + FloodAt(s.W, saturate(n.y * 0.5 + 0.5)) * s.AO);
    c += texCUBElod(_Env, float4(Plan(reflect(-v, n)), r * 5)).rgb * (f0 * ab.x + ab.y) * (_EnvPower * s.AO * s.AO * lerp(1.0, sky, 0.6) * (1 - s.Mirror.a));

    // headlamps
    float3 to = _LampP.xyz - s.W; float dist = length(to); to /= max(dist, 0.01);
    c += diffuse * _LampC.rgb * (saturate(dot(Plan(n), to)) * smoothstep(0.80, 0.97, dot(-to, _LampD.xyz)) * 60 / (12 + dist * dist * 0.25));

    // a bright edge where the surface turns away from the eye
    c += _Rim * ((1.0 - 0.8 * _Night * (1.0 - Indoors(s.W))) * pow(saturate(1 - nv), 4) * s.AO * (0.25 + 0.75 * max(n.y, 0.0)) * s.Alpha);
    return half4(c, 1);
}

half3 Fogged(half3 c, float3 worldPos)
{
    float d = distance(worldPos, _WorldSpaceCameraPos) * _FogC.a;
    return lerp(_FogC.rgb, c, exp(-d * d));
}
half3 Linear(half3 c) { return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878); }
#endif
