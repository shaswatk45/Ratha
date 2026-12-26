// What the camera adds on the command base: glow around bright things, exposure, film curve, darker corners.
Shader "Ratha/BasePost"
{
    Properties { _MainTex ("", 2D) = "black" {} }
    CGINCLUDE
    #include "UnityCG.cginc"
    sampler2D _MainTex, _Glow; float4 _MainTex_TexelSize; float2 _Step; float _Exposure, _GlowPower;
    half3 Box(float2 uv, float r) { float2 d = _MainTex_TexelSize.xy * r; return 0.25 * (tex2D(_MainTex, uv + d).rgb + tex2D(_MainTex, uv - d).rgb + tex2D(_MainTex, uv + float2(d.x, -d.y)).rgb + tex2D(_MainTex, uv + float2(-d.x, d.y)).rgb); }
    half4 Bright (v2f_img i) : SV_Target { half3 c = min(Box(i.uv, 1) * _Exposure, 30); half m = max(c.r, max(c.g, c.b)); return half4(c * saturate((m - 1.1) / max(m, 1e-3)), 1); }
    half4 Down (v2f_img i) : SV_Target { return half4(Box(i.uv, 1), 1); }
    half4 Up (v2f_img i) : SV_Target { return half4(Box(i.uv, 0.75), 1); }
    half3 Film(half3 c)   // the same curve as the web version (ACES)
    {
        c = mul(float3x3(0.59719, 0.35458, 0.04823, 0.07600, 0.90834, 0.01566, 0.02840, 0.13383, 0.83777), c / 0.6);
        c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
        return saturate(mul(float3x3(1.60475, -0.53108, -0.07367, -0.10208, 1.10813, -0.00605, -0.00327, -0.07276, 1.07602), c));
    }
    half4 Final (v2f_img i) : SV_Target
    {
        float2 g = i.uv;
        #if UNITY_UV_STARTS_AT_TOP
        if (_MainTex_TexelSize.y < 0) g.y = 1 - g.y;
        #endif
        half3 c = tex2D(_MainTex, i.uv).rgb * _Exposure + tex2D(_Glow, g).rgb * _GlowPower;
        float2 q = i.uv - 0.5; c *= 1 - 0.45 * dot(q, q);
        c = Film(c); c += (frac(sin(dot(i.pos.xy, float2(12.9898, 78.233))) * 43758.5) - 0.5) / 255;   // hides colour steps in the sky
        return half4(c, 1);
    }
    ENDCG
    SubShader
    {
        Cull Off ZWrite Off ZTest Always
        Pass { CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Bright
            ENDCG }
        Pass { CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Down
            ENDCG }
        Pass { Blend One One CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Up
            ENDCG }
        Pass { CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment Final
            ENDCG }
    }
}
