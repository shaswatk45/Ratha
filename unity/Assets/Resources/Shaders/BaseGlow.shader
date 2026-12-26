// Things that give light: lamps, beacons, tracer rounds, flames of the jets. _Power is per object.
Shader "Ratha/BaseGlow"
{
    Properties { [HDR] _Color ("Colour", Color) = (1,1,1,1) }
    SubShader
    {
        Tags { "RenderType"="Opaque" }
        Cull Off
        Pass
        {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_instancing
            #include "UnityCG.cginc"
            UNITY_INSTANCING_BUFFER_START(Props)
                UNITY_DEFINE_INSTANCED_PROP(float4, _Color)
            UNITY_INSTANCING_BUFFER_END(Props)
            struct appdata { float4 vertex : POSITION; float4 color : COLOR; UNITY_VERTEX_INPUT_INSTANCE_ID };
            struct v2f { float4 pos : SV_POSITION; half4 c : COLOR0; };
            v2f vert (appdata v) { UNITY_SETUP_INSTANCE_ID(v); v2f o; o.pos = UnityObjectToClipPos(v.vertex); o.c = UNITY_ACCESS_INSTANCED_PROP(Props, _Color) * half4(v.color.rgb, 1); return o; }
            half4 frag (v2f i) : SV_Target { return i.c; }
            ENDCG
        }
    }
}
