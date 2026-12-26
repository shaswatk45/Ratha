// Sky of the command base: warm dusty day with drifting clouds, or a night with stars.
Shader "Ratha/BaseSky"
{
    SubShader
    {
        Tags { "Queue"="Background" "RenderType"="Background" "PreviewType"="Skybox" }
        Cull Off ZWrite Off
        Pass
        {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma target 3.0
            #include "UnityCG.cginc"
            sampler2D _Grunge; float _Night, _BaseTime, _Dusty; float4 _ToSun; half4 _FogC;
            struct v2f { float4 pos : SV_POSITION; float3 d : TEXCOORD0; };
            v2f vert (float4 v : POSITION) { v2f o; o.pos = UnityObjectToClipPos(v); o.d = float3(v.x, v.y, -v.z); return o; }
            float hash(float3 p) { return frac(sin(dot(p, float3(12.99, 78.23, 37.7))) * 43758.5); }
            half4 frag (v2f i) : SV_Target
            {
                float3 d = normalize(i.d); float h = max(d.y, 0.0), day = 1.0 - _Night, s = max(dot(d, _ToSun.xyz), 0.0);
                half3 c = lerp(half3(0.95, 0.74, 0.47), half3(0.24, 0.36, 0.42), smoothstep(0.0, 0.55, h)) * 1.05 * day + half3(0.012, 0.015, 0.012) * _Night;
                c += day * (half3(1.0, 0.75, 0.42) * (0.55 * pow(s, 6.0) + 1.6 * pow(s, 60.0)) + half3(24.0, 19.0, 12.0) * smoothstep(0.9993, 0.9997, s)) + _Night * half3(0.9, 0.9, 0.78) * (1.6 * smoothstep(0.9992, 0.9994, s) + 0.05 * pow(s, 40.0));
                float2 q = d.xz / (h + 0.16); float n = tex2Dlod(_Grunge, float4(q * 0.055 + _BaseTime * 0.0006, 0, 0)).r * 0.65 + tex2Dlod(_Grunge, float4(q * 0.17 - _BaseTime * 0.0009, 0, 0)).r * 0.35, cl = smoothstep(0.50, 0.74, n) * smoothstep(0.02, 0.22, h);
                c = lerp(c, lerp(half3(0.62, 0.52, 0.42), half3(1.45, 1.28, 1.05), smoothstep(0.52, 0.78, tex2Dlod(_Grunge, float4(q * 0.055 + 0.012 * _ToSun.xz + _BaseTime * 0.0006, 0, 0)).r)) * (day + 0.02), cl * 0.8);
                float3 st = floor(d * 170.0); c += _Night * (1.0 - cl) * smoothstep(0.05, 0.3, h) * step(0.9965, hash(st)) * (1 - smoothstep(0.1, 0.5, length(frac(d * 170.0) - 0.5))) * 1.4;
                return half4(lerp(c, _FogC.rgb, max(1 - smoothstep(0.0, 0.16, d.y), _Dusty)), 1);
            }
            ENDCG
        }
    }
}
