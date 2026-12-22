// Graph-paper ground that receives shadows and fades into the background colour.
Shader "Ratha/Ground"
{
    Properties
    {
        _Color ("Paper", Color) = (1,1,1,1)
        _Line ("Grid line", Color) = (0,0,0,0.15)
        _Shade ("Shadow", Color) = (0,0,0,0.35)
        _Fade ("Background", Color) = (1,1,1,1)
        _FadeStart ("Fade start (m)", Float) = 14
        _FadeEnd ("Fade end (m)", Float) = 40
    }
    SubShader
    {
        Tags { "RenderType"="Opaque" }
        Pass
        {
            Tags { "LightMode"="ForwardBase" }
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_fwdbase nolightmap nodynlightmap novertexlight
            #pragma target 3.0
            #include "UnityCG.cginc"
            #include "AutoLight.cginc"
            fixed4 _Color, _Line, _Shade, _Fade; float _FadeStart, _FadeEnd;
            struct v2f { float4 pos : SV_POSITION; float3 world : TEXCOORD0; SHADOW_COORDS(1) };
            v2f vert (appdata_base v)
            {
                v2f o;
                o.pos = UnityObjectToClipPos(v.vertex);
                o.world = mul(unity_ObjectToWorld, v.vertex).xyz;
                TRANSFER_SHADOW(o)
                return o;
            }
            float grid (float2 p, float width)
            {
                float2 w = max(fwidth(p), 1e-5);
                float2 d = abs(frac(p - 0.5) - 0.5) / w;
                return saturate(width - min(d.x, d.y)) * saturate(1.0 - max(w.x, w.y) * 2.0);
            }
            fixed4 frag (v2f i) : SV_Target
            {
                fixed3 c = _Color.rgb;
                c = lerp(c, _Line.rgb, _Line.a * max(0.5 * grid(i.world.xz, 1.0), grid(i.world.xz / 5.0, 1.5)));
                c = lerp(c, _Shade.rgb, _Shade.a * (1 - SHADOW_ATTENUATION(i)));
                return fixed4(lerp(c, _Fade.rgb, smoothstep(_FadeStart, _FadeEnd, length(i.world.xz))), 1);
            }
            ENDCG
        }
    }
    FallBack "VertexLit"
}
