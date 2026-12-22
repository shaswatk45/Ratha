// Flat colour without lighting: drawing lines, status discs and the see-through hull.
Shader "Ratha/Ink"
{
    Properties { _Color ("Colour", Color) = (0,0,0,1) }
    SubShader
    {
        Tags { "Queue"="Transparent" "RenderType"="Transparent" }
        Blend SrcAlpha OneMinusSrcAlpha
        ZWrite Off
        Offset -1, -1
        Pass
        {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "UnityCG.cginc"
            fixed4 _Color;
            float4 vert (float4 p : POSITION) : SV_POSITION { return UnityObjectToClipPos(p); }
            fixed4 frag () : SV_Target { return _Color; }
            ENDCG
        }
    }
}
