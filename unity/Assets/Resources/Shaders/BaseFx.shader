// Smoke, dust, fire and sparks. A particle is written once, at birth; its place now follows from its age.
Shader "Ratha/BaseFx"
{
    Properties
    {
        _Hot ("Glowing", Float) = 0
        [Enum(UnityEngine.Rendering.BlendMode)] _Src ("Source", Float) = 5
        [Enum(UnityEngine.Rendering.BlendMode)] _Dst ("Destination", Float) = 10
    }
    SubShader
    {
        Tags { "Queue"="Transparent+20" "RenderType"="Transparent" }
        Blend [_Src] [_Dst] ZWrite Off Cull Off
        Pass
        {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma target 3.0
            #include "UnityCG.cginc"
            sampler2D _Grunge; float _Hot, _BaseTime; half4 _Lit, _FogC; UNITY_DECLARE_DEPTH_TEXTURE(_CameraDepthTexture);
            // tangent: birth, length, first size, last size.  color: colour, fall.  uv: corner
            struct appdata { float4 vertex : POSITION; float3 vel : NORMAL; float4 life : TANGENT; float4 tint : TEXCOORD1; float2 uv : TEXCOORD0; };
            struct v2f { float4 pos : SV_POSITION; float2 uv : TEXCOORD0; float4 s : TEXCOORD1; half4 c : TEXCOORD2; float4 k : TEXCOORD3; };
            v2f vert (appdata v)
            {
                v2f o; UNITY_INITIALIZE_OUTPUT(v2f, o);
                float age = _BaseTime - v.life.x, k = age / v.life.y;
                if (k < 0 || k > 1) { o.pos = float4(2, 2, 2, 1); return o; }
                float3 p = v.vertex.xyz + v.vel * (1.0 - exp(-age * 1.4)) / 1.4; p.y += v.tint.w * age * age * 0.5; p.y = max(p.y, 0.03);
                float size = lerp(v.life.z, v.life.w, sqrt(k));
                float4 e = mul(UNITY_MATRIX_V, float4(p, 1)); e.xy += v.uv * size;
                o.pos = mul(UNITY_MATRIX_P, e); o.uv = v.uv; o.s = ComputeScreenPos(o.pos); o.s.z = -e.z;
                o.c = half4(v.tint.rgb, smoothstep(0.5, 2.2, -e.z)); o.k = float4(k, frac(v.life.x * 7.31 + v.vertex.x), size, length(e.xyz));
                return o;
            }
            half4 frag (v2f i) : SV_Target
            {
                float k = i.k.x, seed = i.k.y; float gap = LinearEyeDepth(SAMPLE_DEPTH_TEXTURE_PROJ(_CameraDepthTexture, UNITY_PROJ_COORD(i.s))) - i.s.z;
                float fog = i.k.w * _FogC.a; fog = exp(-fog * fog);
                if (_Hot > 0.5) { float a = smoothstep(0.5, 0.0, length(i.uv)); return half4(i.c.rgb * a * a * (1.0 - k * k) * fog * saturate(gap * 6), 1); }
                float t = seed * 6.28 + k * 0.8, sn, cs; sincos(t, sn, cs); float2 r = float2(cs * i.uv.x - sn * i.uv.y, sn * i.uv.x + cs * i.uv.y);
                float n = tex2D(_Grunge, r * 0.42 + seed).r, m = smoothstep(0.5, 0.08, length(i.uv)) * smoothstep(0.22, 0.75, n + 0.25 * (1.0 - k));
                float alpha = m * smoothstep(0.0, 0.08, k) * (1.0 - k) * 0.62 * i.c.a * saturate(gap / (0.3 + i.k.z * 0.25));
                return half4(lerp(_FogC.rgb, i.c.rgb * _Lit.rgb * (0.72 + 0.5 * (0.5 + i.uv.y)), fog), alpha);
            }
            ENDCG
        }
    }
}
