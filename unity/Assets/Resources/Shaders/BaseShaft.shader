// Sunlight falling through a roof light of the hall, made visible by dust. The ray stops at whatever stands in it.
Shader "Ratha/BaseShaft"
{
    Properties { _X ("Middle of the roof light", Float) = 0 }
    SubShader
    {
        Tags { "Queue"="Transparent+10" "RenderType"="Transparent" }
        Blend One One ZWrite Off ZTest Always Cull Front
        Pass
        {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma target 3.0
            #include "UnityCG.cginc"
            sampler2D _Grunge; float _X, _BaseTime, _Shafts; UNITY_DECLARE_DEPTH_TEXTURE(_CameraDepthTexture);
            struct v2f { float4 pos : SV_POSITION; float3 w : TEXCOORD0; float4 s : TEXCOORD1; };
            v2f vert (float4 v : POSITION) { v2f o; o.pos = UnityObjectToClipPos(v); o.w = mul(unity_ObjectToWorld, v).xyz; o.s = ComputeScreenPos(o.pos); return o; }
            float2 slab(float3 o, float3 r, float3 lo, float3 hi) { float3 i = 1.0 / r, a = (lo - o) * i, b = (hi - o) * i, n = min(a, b), f = max(a, b); return float2(max(max(n.x, n.y), n.z), min(min(f.x, f.y), f.z)); }
            half4 frag (v2f i) : SV_Target
            {
                float3 eye = _WorldSpaceCameraPos, ray = normalize(i.w - eye);
                float depth = LinearEyeDepth(SAMPLE_DEPTH_TEXTURE_PROJ(_CameraDepthTexture, UNITY_PROJ_COORD(i.s))) / max(dot(ray, -UNITY_MATRIX_V[2].xyz), 0.05);
                float3 o = float3(eye.x, eye.y, -eye.z), r = float3(ray.x, ray.y, -ray.z) + 1e-5;
                float3 oq = float3(o.x + 0.38 * (18.0 - o.y), o.y, o.z - 0.30 * (18.0 - o.y)), rq = float3(r.x - 0.38 * r.y, r.y, r.z + 0.30 * r.y);   // straighten the slanted shaft
                float2 t = slab(oq, rq, float3(_X - 2.5, 0.0, -27.0), float3(_X + 2.5, 18.0, 14.0)); t.x = max(t.x, 0.0); t.y = min(t.y, depth);
                float len = t.y - t.x; if (len <= 0.0) return 0; float3 p = o + r * (t.x + len * 0.45);
                float d = tex2Dlod(_Grunge, float4(p.xy * 0.05 + float2(_BaseTime * 0.005, -_BaseTime * 0.003) + p.z * 0.03, 0, 0)).r + tex2Dlod(_Grunge, float4(p.zy * 0.08 - _BaseTime * 0.004, 0, 0)).r * 0.6;
                return half4(half3(1.0, 0.80, 0.52) * (1.0 - exp(-len * 0.042 * d)) * (0.42 + 0.7 * pow(max(dot(r, float3(0.342, 0.90, -0.27)), 0.0), 3.0)) * _Shafts, 1.0);
            }
            ENDCG
        }
    }
}
