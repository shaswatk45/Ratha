// The flag: waves, and sunlight from behind shines through.
Shader "Ratha/BaseFlag"
{
    Properties { _MainTex ("Flag", 2D) = "white" {} }
    SubShader
    {
        Tags { "RenderType"="Opaque" }
        Cull Off
        Pass
        {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "RathaBase.cginc"
            sampler2D _MainTex; float4 _ToSun;
            struct v2f { float4 pos : SV_POSITION; float2 uv : TEXCOORD0; float3 n : TEXCOORD1; float3 w : TEXCOORD2; };
            v2f vert (appdata_base v)
            {
                v2f o; float2 u = v.texcoord.xy; float t = _BaseTime, h = 0.13 * smoothstep(0, 1, u.x);
                v.vertex.z += h * (sin(u.x * 7.0 - t * 4.2 + u.y * 1.3) * 0.7 + sin(u.x * 13.0 - t * 6.1) * 0.3);
                float3 n = normalize(float3(-0.65 * cos(u.x * 7.0 - t * 4.2 + u.y * 1.3) * smoothstep(0, 1, u.x), 0, 1));
                o.pos = UnityObjectToClipPos(v.vertex); o.uv = u; o.n = UnityObjectToWorldNormal(n); o.w = mul(unity_ObjectToWorld, v.vertex).xyz; return o;
            }
            half4 frag (v2f i, bool front : SV_IsFrontFace) : SV_Target
            {
                half3 c = tex2D(_MainTex, front ? float2(1 - i.uv.x, i.uv.y) : i.uv).rgb;   // readable from both sides
                float3 n = normalize(i.n) * (front ? 1 : -1), sun = Plan(_ToSun.xyz); half day = 1 - _Night;
                float through = max(dot(-n, sun), 0) * 0.9 + 1.6 * pow(max(dot(normalize(i.w - _WorldSpaceCameraPos), sun), 0), 5);
                half3 r = c * (2.0 * day * saturate(dot(n, sun)) + half3(1.35, 1.0, 0.72) * through * day + 0.25 * lerp(1, 0.5, _Night));
                return half4(Fogged(r, i.w), 1);
            }
            ENDCG
        }
    }
}
