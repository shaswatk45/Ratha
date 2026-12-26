// See-through helpers of the command base: 0 soft shadow under a vehicle, 1 headlamp beam, 2 marker beam, 3 rotor disc.
Shader "Ratha/BaseSoft"
{
    Properties
    {
        _Color ("Colour", Color) = (1,1,1,1)
        _Kind ("Kind", Float) = 0
        [Enum(UnityEngine.Rendering.BlendMode)] _Src ("Source", Float) = 5
        [Enum(UnityEngine.Rendering.BlendMode)] _Dst ("Destination", Float) = 10
    }
    SubShader
    {
        Tags { "Queue"="Transparent" "RenderType"="Transparent" }
        Blend [_Src] [_Dst] ZWrite Off Cull Off Offset -2, -4
        Pass
        {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_instancing
            #include "UnityCG.cginc"
            float _Kind;
            UNITY_INSTANCING_BUFFER_START(Props)
                UNITY_DEFINE_INSTANCED_PROP(float4, _Color)
            UNITY_INSTANCING_BUFFER_END(Props)
            struct appdata { float4 vertex : POSITION; float3 normal : NORMAL; float2 uv : TEXCOORD0; UNITY_VERTEX_INPUT_INSTANCE_ID };
            struct v2f { float4 pos : SV_POSITION; float2 uv : TEXCOORD0; float3 n : TEXCOORD1; float3 w : TEXCOORD2; half4 c : COLOR0; };
            v2f vert (appdata v)
            {
                UNITY_SETUP_INSTANCE_ID(v); v2f o;
                o.pos = UnityObjectToClipPos(v.vertex); o.uv = v.uv; o.n = UnityObjectToWorldNormal(v.normal); o.w = mul(unity_ObjectToWorld, v.vertex).xyz; o.c = UNITY_ACCESS_INSTANCED_PROP(Props, _Color);
                return o;
            }
            half4 frag (v2f i) : SV_Target
            {
                if (_Kind < 0.5) { float2 a = 1 - smoothstep(0.26, 0.5, abs(i.uv - 0.5)); return half4(i.c.rgb, i.c.a * a.x * a.y); }
                if (_Kind < 1.5) { float f = abs(dot(normalize(i.n), normalize(_WorldSpaceCameraPos - i.w))); return half4(i.c.rgb * pow(max(i.uv.y, 0), 2.2) * f * f, 1); }
                if (_Kind < 2.5) return half4(i.c.rgb * pow(saturate(1 - i.uv.y), 2), 1);
                return i.c;
            }
            ENDCG
        }
    }
}
