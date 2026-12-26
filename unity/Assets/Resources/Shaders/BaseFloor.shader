// Concrete floor of the hall: oil, track marks, painted bays, wet patches that mirror the hall, and the wash pit's water.
Shader "Ratha/BaseFloor"
{
    SubShader
    {
        Tags { "RenderType"="Opaque" }
        CGPROGRAM
        #pragma surface surf Ratha finalcolor:fin noambient nolightmap nodynlightmap nodirlightmap nometa nofog noforwardadd nolppv noshadowmask
        #pragma target 4.0
        #include "RathaBase.cginc"
        sampler2D _MirrorTex; half _MirrorOn;
        struct Input { float3 worldPos; float4 screenPos; };
        float Band(float d, float w) { return 1.0 - smoothstep(w, w + 0.02 + fwidth(d), abs(d)); }

        void surf (Input IN, inout SurfaceOutputRatha o)
        {
            float3 w = Plan(IN.worldPos); float2 p = w.xz; float4 g = tex2D(_Grunge, p * 0.055), f = tex2D(_Grunge, p * 0.62 + 0.2); float3 n = tex2D(_Nrm, p * 0.9).rgb;
            half3 c = half3(0.150, 0.142, 0.124) * (0.62 + 0.6 * g.r) * (0.82 + 0.36 * f.g);
            c *= 1.0 - 0.6 * (1 - smoothstep(0.0, 0.05, tex2D(_Grunge, p * 0.07 + 0.3).a)) * smoothstep(0.45, 0.7, g.g);
            float2 j = abs(frac(p / 4.0) - 0.5) * 4.0; c *= 1.0 - 0.55 * (1.0 - smoothstep(0.012, 0.03 + fwidth(p.x), 2.0 - max(j.x, j.y)));
            float bx = abs(frac(p.x / 16.0) * 16.0 - 8.0), row = p.y < -2.0 ? p.y + 17.0 : 13.0 - p.y, has = p.y < -2.0 ? 1.0 : step(16.0, abs(p.x));
            c *= 1.0 - 0.42 * has * smoothstep(0.70, 1.0, tex2D(_Grunge, p * 0.13 + 0.71).b) * (1 - smoothstep(1.5, 3.6, bx));
            c *= 1.0 - 0.38 * has * exp(-pow((bx - 1.5) / 0.27, 2.0)) * (0.55 + 0.45 * step(0.5, frac(p.y * 6.5))) * smoothstep(0.25, 0.6, f.r);
            c *= 1.0 - 0.34 * exp(-pow((abs(p.x) - 1.5) / 0.3, 2.0)) * smoothstep(-6.0, 0.0, p.y) * smoothstep(0.2, 0.6, f.r);
            float ln = has * max(Band(bx - 2.9, 0.06) * step(-5.4, row) * step(row, 5.6), step(bx, 2.95) * max(Band(row - 5.6, 0.06), Band(row + 5.4, 0.06)));
            ln = max(ln, step(abs(p.x), 44.0) * max(Band(p.y + 9.2, 0.08), Band(p.y - 5.2, 0.08)));
            c = lerp(c, half3(0.55, 0.36, 0.05) * (0.6 + 0.5 * f.g), ln * smoothstep(0.32, 0.5, f.r + 0.25 * g.g));
            float d = PoolDistance(p), pool = 1.0 - smoothstep(0.0, 0.02, d);
            c = lerp(c, lerp((half3)0.03, half3(0.55, 0.36, 0.05), step(0.5, frac((p.x + p.y) * 1.6))) * (0.55 + 0.6 * f.g), step(0.02, d) * (1.0 - smoothstep(0.26, 0.28, d)) * smoothstep(0.2, 0.4, f.r + 0.2));
            float wet = smoothstep(0.60, 0.70, tex2D(_Grunge, p * 0.048 + 0.4).r + 0.40 * (1.0 - smoothstep(0.1, 3.4, d))) * (1.0 - pool);
            c *= 1.0 - 0.55 * wet; float2 slope = (n.rg * 2.0 - 1.0) * (1.0 - wet) * 0.12;
            float3 r = normalize(IN.worldPos - _WorldSpaceCameraPos);
            // 40 cm of water: look at the tiles where the bent ray meets them
            float2 rip = tex2D(_Nrm, p * 0.16 + _BaseTime * 0.018).rg + tex2D(_Nrm, p * 0.23 - _BaseTime * 0.014).rg - 1.0, q = p + Plan(r).xz / max(-r.y, 0.28) * 0.3 + rip * 0.09, t = abs(frac(q / 0.3) - 0.5);
            float inside = step(_Pool.x, q.x) * step(q.x, _Pool.z) * step(_Pool.y, q.y) * step(q.y, _Pool.w);
            half3 b = lerp(half3(0.10, 0.17, 0.155), half3(0.16, 0.235, 0.21), tex2Dlod(_Grunge, float4(floor(q / 0.3) * 0.137, 0, 0)).r) * (1.0 - 0.5 * smoothstep(0.455, 0.48, max(t.x, t.y))) * lerp(0.4, 1.0, inside);
            b += half3(0.20, 0.32, 0.28) * min(Caustic(q * 1.25), 1.1) * 0.6 * lerp(0.35, 1.0, inside);
            c = lerp(c, b * half3(0.72, 0.95, 0.88), pool); slope = lerp(slope, rip * 0.16, pool);

            wet = max(wet, pool);
            o.Albedo = c; o.Rough = lerp(0.62 + 0.3 * tex2D(_Grunge, p * 0.4).g, 0.05, wet); o.Metal = 0; o.AO = 1; o.Alpha = 0; o.W = w; o.Emission = 0;
            o.N = normalize(float3(slope.x, 1, -slope.y));
            float2 u = IN.screenPos.xy / IN.screenPos.w + slope * float2(0.22, 0.35), h1 = float2(0.0016, 0.0008), h2 = float2(-0.0008, 0.0016);
            half3 mir = 0.25 * (tex2D(_MirrorTex, u + h1).rgb + tex2D(_MirrorTex, u - h1).rgb + tex2D(_MirrorTex, u + h2).rgb + tex2D(_MirrorTex, u - h2).rgb);
            mir /= 1.0 + 0.75 * max(mir.r, mir.g);
            float F = 0.05 + 0.95 * pow(1.0 - saturate(-r.y), 4.0);
            o.Mirror = half4(mir, _MirrorOn * clamp(lerp(0.10 * F + 0.015, 0.16 + 0.95 * F, wet), 0.0, 0.92));
        }
        void fin (Input IN, SurfaceOutputRatha o, inout fixed4 c) { c.rgb = Fogged(lerp(c.rgb, o.Mirror.rgb, o.Mirror.a), IN.worldPos); }
        ENDCG
    }
    FallBack "VertexLit"
}
