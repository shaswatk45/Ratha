// The one material for vehicles, crew and buildings of the command base: every vertex says what it is made of.
// Paint chips to primer and steel, rust runs down, dust settles on top, cloth, rubber and glass shine differently.
Shader "Ratha/Surface"
{
    Properties
    {
        _Camo ("Camouflage", Float) = 0
        _CamoB ("Camouflage 2", Color) = (0,0,0,1)
        _CamoC ("Camouflage 3", Color) = (0,0,0,1)
        _Dust ("Dust", Range(0,1)) = 1
        _Crew ("Walking figures", Float) = 0
        [Enum(UnityEngine.Rendering.CullMode)] _Cull ("Cull", Float) = 2
    }
    SubShader
    {
        Tags { "RenderType"="Opaque" }
        Cull [_Cull]
        CGPROGRAM
        #pragma surface surf Ratha vertex:vert finalcolor:fin fullforwardshadows addshadow noambient nolightmap nodynlightmap nodirlightmap nometa nofog noforwardadd nolppv noshadowmask
        #pragma target 4.0
        #pragma multi_compile_instancing
        #include "RathaBase.cginc"

        half _Camo, _Dust, _Crew; fixed4 _CamoB, _CamoC;
        UNITY_INSTANCING_BUFFER_START(Props)
            UNITY_DEFINE_INSTANCED_PROP(float4, _Walk)       // phase and stride of a walking figure
        UNITY_INSTANCING_BUFFER_END(Props)

        struct appdata { float4 vertex : POSITION; float3 normal : NORMAL; float4 color : COLOR; float4 texcoord : TEXCOORD0; float4 texcoord1 : TEXCOORD1; float4 texcoord2 : TEXCOORD2; UNITY_VERTEX_INPUT_INSTANCE_ID };
        struct Input { float3 worldPos; float3 p; float3 n; half4 col; half4 srf; };

        void vert (inout appdata v, out Input o)
        {
            UNITY_INITIALIZE_OUTPUT(Input, o);
            float limb = round(v.color.a * 255) - 2;
            if (_Crew > 0.5 && abs(limb) > 0.5)
            {
                float4 walk = UNITY_ACCESS_INSTANCED_PROP(Props, _Walk);
                float py = abs(limb) > 1.5 ? 1.42 : 0.92, a = sin(_BaseTime * 7.4 + walk.x) * sign(limb) * walk.y * 0.52, c = cos(a), n = sin(a), dy = v.vertex.y - py;
                v.vertex.xy = float2(v.vertex.x * c - dy * n, py + v.vertex.x * n + dy * c);
            }
            o.p = Plan(v.vertex.xyz); o.n = Plan(v.normal); o.col = half4(Linear(v.color.rgb), 1); o.srf = v.texcoord;
        }

        float Kind(float k, float want) { return 1.0 - step(0.5, abs(k - want)); }

        void surf (Input IN, inout SurfaceOutputRatha o)
        {
            float3 w = Plan(IN.worldPos), n0 = normalize(IN.n), a = abs(n0), T, B; float2 uv;
            // the side a pixel faces decides its texture axes: one lookup instead of three
            if (a.y >= a.x && a.y >= a.z) { uv = IN.p.xz; T = float3(1,0,0); B = float3(0,0,1); }
            else if (a.x >= a.z) { uv = IN.p.zy; T = float3(0,0,1); B = float3(0,1,0); }
            else { uv = IN.p.xy; T = float3(1,0,0); B = float3(0,1,0); }
            float kind = IN.srf.z * 255 / 32, metal0 = Kind(kind, 0), paint = Kind(kind, 1), rubber = Kind(kind, 2), glass = Kind(kind, 3), canvas = Kind(kind, 4), fins = Kind(kind, 5), wall = Kind(kind, 6);
            float4 g = tex2D(_Grunge, uv * 0.23), f = tex2D(_Grunge, uv * 1.6 + 0.31); float3 t = tex2D(_Nrm, uv * 1.5).rgb;

            half3 c = IN.col.rgb;
            float m = 0.5 * (tex2D(_Grunge, IN.p.xz * 0.11 + 0.13).r + tex2D(_Grunge, IN.p.xy * float2(0.11, 0.16) + 0.57).r);
            c = lerp(c, _CamoB.rgb, _Camo * paint * smoothstep(0.545, 0.565, m));
            c = lerp(c, _CamoC.rgb, _Camo * paint * (1 - smoothstep(0.425, 0.445, m)));
            c *= (0.74 + 0.5 * g.r) * (0.86 + 0.28 * f.g);
            float edge = smoothstep(0.12, 0.3, 1.0 - max(a.x, max(a.y, a.z)));
            float chip = (paint + wall * 0.6) * smoothstep(0.80, 0.90, f.b * 0.72 + g.b * 0.2 + edge * 0.26);
            c = lerp(c, lerp(half3(0.10, 0.085, 0.075), half3(0.24, 0.10, 0.04), f.r), chip);
            float streak = tex2D(_Grunge, float2(uv.x * 0.9, uv.y * 0.07)).g * (1.0 - a.y);
            c = lerp(c, half3(0.19, 0.095, 0.045), (paint + wall) * 0.55 * smoothstep(0.66, 0.92, streak));
            float dust = _Dust * clamp(max(n0.y, 0.0) * smoothstep(0.3, 0.75, g.g) * 0.5 + (1 - smoothstep(0.1, 1.25, w.y)) * (0.2 + 0.75 * g.r), 0.0, 0.85) * (1.0 - glass);
            c = lerp(c, half3(0.30, 0.235, 0.155) * (0.75 + 0.5 * f.g), dust);
            c *= 1.0 - fins * 0.6 * step(0.5, frac(IN.p.y * 58.0));

            float2 s = t.rg * 2.0 - 1.0; s *= 0.22 - 0.11 * metal0 + 0.4 * rubber + 0.25 * canvas - 0.2 * glass + 0.35 * chip;
            s.x += wall * 0.6 * cos(uv.x * 20.944) * (1.0 - smoothstep(0.12, 0.42, fwidth(uv.x) * 3.333));   // ribbed sheet, fading before it would shimmer
            float3 nn = normalize(n0 + T * s.x + B * s.y);
            o.N = UnityObjectToWorldNormal(Plan(nn));
            o.W = w;
            o.Albedo = c;
            o.Rough = clamp(lerp(lerp(IN.srf.x * (0.78 + 0.44 * f.r), 0.42, chip), 0.96, dust), 0.04, 1.0);
            o.Metal = lerp(IN.srf.y, 0.85, chip) * (1.0 - dust);
            o.AO = IN.srf.w * (0.82 + 0.18 * t.b) * lerp(1.0, 0.55 + 0.45 * smoothstep(0.0, 1.4, w.y), wall);
            o.Alpha = 1.0 - wall;
            o.Mirror = 0;

            // light from the wash pit rippling over what stands beside it
            float near = (1.0 - smoothstep(0.0, 3.4, PoolDistance(w.xz))) * (1 - smoothstep(0.3, 2.6, w.y)) * (1.0 - max(n0.y, 0.0));
            o.Emission = near > 0.01 ? half3(0.45, 0.78, 0.72) * Caustic(float2(w.x + w.z, w.y * 1.3) * 1.4) * near * (0.04 + c) : 0;
            if (_Scan.w > 0.5 && distance(w.xz, _Scan.xz) < 5.5)
            {
                float q = w.y - _Scan.y; float2 h = abs(frac(IN.p.xz * 4.0) - 0.5);
                o.Emission += half3(1.0, 0.36, 0.10) * (2.6 * exp(-abs(q) * 26.0) + 0.5 * exp(-max(q, 0.0) * 2.2) * step(0.0, q) * step(0.46, max(h.x, h.y)));
            }
        }

        void fin (Input IN, SurfaceOutputRatha o, inout fixed4 c) { c.rgb = Fogged(c.rgb, IN.worldPos); }
        ENDCG
    }
}
