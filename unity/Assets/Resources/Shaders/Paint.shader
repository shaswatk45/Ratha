// Painted metal: base colour x vertex colour, with an emission used for highlighting.
Shader "Ratha/Paint"
{
    Properties
    {
        _Color ("Colour", Color) = (1,1,1,1)
        _Glow ("Glow", Color) = (0,0,0,0)
        _Smooth ("Smoothness", Range(0,1)) = 0.2
        _Metal ("Metalness", Range(0,1)) = 0
        [Enum(UnityEngine.Rendering.CullMode)] _Cull ("Cull", Float) = 2
    }
    SubShader
    {
        Tags { "RenderType"="Opaque" }
        Cull [_Cull]
        CGPROGRAM
        #pragma surface surf Standard fullforwardshadows addshadow nolightmap nodynlightmap nometa
        #pragma target 3.0
        fixed4 _Color, _Glow; half _Smooth, _Metal;
        struct Input { float4 color : COLOR; };
        void surf (Input IN, inout SurfaceOutputStandard o)
        {
            o.Albedo = _Color.rgb * IN.color.rgb;
            o.Emission = _Glow.rgb;
            o.Smoothness = _Smooth;
            o.Metallic = _Metal;
        }
        ENDCG
    }
    FallBack "VertexLit"
}
