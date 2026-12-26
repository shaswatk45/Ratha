// The yard, roads, helipad markings, range and hills, painted by position. The hall's own floor is BaseFloor.
Shader "Ratha/BaseGround"
{
    SubShader
    {
        Tags { "RenderType"="Opaque" }
        CGPROGRAM
        #pragma surface surf Ratha finalcolor:fin noambient nolightmap nodynlightmap nodirlightmap nometa nofog noforwardadd nolppv noshadowmask
        #pragma target 4.0
        #include "RathaBase.cginc"
        struct Input { float3 worldPos; float3 worldNormal; };
        float Band(float d, float w) { return 1.0 - smoothstep(w, w + 0.02 + fwidth(d), abs(d)); }

        void surf (Input IN, inout SurfaceOutputRatha o)
        {
            float3 w = Plan(IN.worldPos); float2 p = w.xz;
            clip(max(abs(p.x) - 47.9, abs(p.y) - 29.9));
            float4 g = tex2D(_Grunge, p * 0.012), f = tex2D(_Grunge, p * 0.21 + 0.2), e = tex2D(_Grunge, p * 0.75); float3 n = tex2D(_Nrm, p * 0.5).rgb;
            // far away the fine grain would show as a repeating pattern: it fades to its average
            float4 mean = tex2Dlod(_Grunge, float4(0, 0, 0, 8)); float away = distance(IN.worldPos, _WorldSpaceCameraPos); e = lerp(e, mean, smoothstep(18.0, 70.0, away)); f = lerp(f, mean, 0.85 * smoothstep(60.0, 220.0, away)); n = lerp(n, float3(0.5, 0.5, 1), smoothstep(12.0, 60.0, away));
            float rough = 0.95; float2 slope = (n.rg * 2.0 - 1.0) * 0.35;
            half3 sand = lerp(half3(0.36, 0.265, 0.155), half3(0.27, 0.20, 0.12), g.g) * (0.72 + 0.42 * f.r) * (0.86 + 0.28 * e.g), grass = lerp(half3(0.165, 0.16, 0.07), half3(0.24, 0.205, 0.095), f.g) * (0.7 + 0.6 * e.r);
            half3 c = lerp(sand, grass, smoothstep(0.42, 0.62, g.r + 0.18 * (f.g - 0.5)) * 0.85); c = lerp(c, half3(0.25, 0.205, 0.15) * (0.6 + 0.8 * f.b), smoothstep(4.0, 26.0, w.y) * 0.6);
            // concrete of the yard
            float2 a = abs(p - float2(0.0, 74.0)) - float2(116.0, 44.0); float yard = max(a.x, a.y), ave = max(abs(p.x) - 10.0, max(30.0 - p.y, p.y - 190.0)), con = 1.0 - smoothstep(-0.3, 0.3, min(yard, ave) + 1.2 * (f.r - 0.5));
            half3 k = half3(0.265, 0.245, 0.205) * (0.74 + 0.4 * g.b) * (0.82 + 0.34 * f.g); float2 j = abs(frac(p / 6.0) - 0.5) * 6.0;
            k *= 1.0 - 0.4 * (1.0 - smoothstep(0.02, 0.06 + fwidth(p.x) + fwidth(p.y), 3.0 - max(j.x, j.y))); k *= 1.0 - 0.45 * smoothstep(0.72, 1.0, tex2D(_Grunge, p * 0.07 + 0.71).b); k *= 1.0 - 0.3 * exp(-pow((abs(p.x) - 1.5) / 0.3, 2.0)) * smoothstep(0.2, 0.6, e.r);
            k = lerp(k, sand, smoothstep(0.62, 0.9, f.r) * 0.35); c = lerp(c, k, con); rough = lerp(rough, 0.88, con); slope *= 1 - 0.7 * con;
            // ring road
            float2 q = abs(p - float2(0.0, 45.0)) - float2(135.0, 105.0) + 34.0; float ring = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 34.0, on = 1.0 - smoothstep(4.4, 4.9, abs(ring) + 0.6 * (f.r - 0.5));
            k = half3(0.085, 0.082, 0.073) * (0.8 + 0.5 * f.g) * (0.85 + 0.3 * e.r); k = lerp(k, sand * 0.7, smoothstep(0.55, 0.85, f.r) * 0.4); float dash = abs(q.x) > abs(q.y) ? p.y : p.x;
            k = lerp(k, half3(0.5, 0.45, 0.33), saturate(Band(ring, 0.07) * step(0.5, frac(dash / 6.0)) * 0.8 + Band(abs(ring) - 4.0, 0.06) * 0.6)); c = lerp(c, k, on); slope *= 1.0 - 0.7 * on;
            // painted lines: parade square, helipad, crossing, firing line
            float2 w1 = abs(p - float2(-68.0, 77.0)) - float2(39.0, 27.0); float ln = Band(max(w1.x, w1.y), 0.12);
            float dh = length(p - float2(62.0, 78.0)); ln = max(ln, max(Band(dh - 13.0, 0.25), Band(dh - 11.8, 0.08))); float2 hh = abs(p - float2(62.0, 78.0)); ln = max(ln, step(hh.y, 4.2) * Band(hh.x - 2.6, 0.45)); ln = max(ln, step(hh.x, 2.7) * Band(hh.y, 0.45));
            ln = max(ln, step(abs(p.x), 10.0) * step(abs(p.y - 142.0), 1.6) * step(0.5, frac(p.x / 1.8))); ln = max(ln, step(abs(p.x), 60.0) * Band(p.y - 170.0, 0.12)); ln = max(ln, Band(abs(p.x) - 9.4, 0.09) * step(30.0, p.y) * step(p.y, 168.0));
            c = lerp(c, half3(0.62, 0.55, 0.40), ln * smoothstep(0.25, 0.5, f.r + 0.2) * 0.85);
            c = lerp(c, half3(0.05, 0.045, 0.035), 0.75 * smoothstep(0.80, 0.95, tex2D(_Grunge, p * 0.028 + 0.6).b) * smoothstep(215.0, 260.0, p.y) * (1 - smoothstep(60.0, 90.0, abs(p.x))));   // scorched ground on the range
            o.Albedo = c; o.Rough = rough; o.Metal = 0; o.AO = 1; o.Alpha = 0; o.W = w; o.Emission = 0; o.Mirror = 0;
            o.N = normalize(IN.worldNormal + float3(slope.x, 0, -slope.y));
        }
        void fin (Input IN, SurfaceOutputRatha o, inout fixed4 c) { c.rgb = Fogged(c.rgb, IN.worldPos); }
        ENDCG
    }
    FallBack "VertexLit"
}
