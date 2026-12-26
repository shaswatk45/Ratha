using UnityEngine;

namespace Ratha
{
    /// <summary>
    /// What a camera adds on the command base: the mirror image in the hall's wet floor, then glow, exposure and film curve.
    /// Sits on each camera and is switched on only while the base is open. The editor's preview uses it for the Scene view as well.
    /// </summary>
    [ExecuteAlways, ImageEffectAllowedInSceneView, RequireComponent(typeof(Camera))]
    public sealed class BaseLook : MonoBehaviour
    {
        public static float Exposure = 1;
        private static readonly RenderTexture[] Steps = new RenderTexture[6];
        private Material _post;
        private Camera _camera, _mirrorCamera;
        private RenderTexture _mirror;

        private void Awake()
        {
            _camera = GetComponent<Camera>();
            _post = new Material(Resources.Load<Shader>("Shaders/BasePost")) { hideFlags = HideFlags.DontSave };
        }

        private void OnDestroy()
        {
            Scenery.Discard(_post);
            if (_mirror) _mirror.Release();
            if (_mirrorCamera) Scenery.Discard(_mirrorCamera.gameObject);
        }

        /// <summary>Before the view is drawn: the hall as seen from below the floor.</summary>
        private void OnPreCull()
        {
            var p = transform.position;
            bool seen = Application.isPlaying && App.Quality == "High" && Mathf.Abs(p.x) < 60 && p.z > -60 && p.z < 34 && p.y < 17;
            Shader.SetGlobalFloat("_MirrorOn", seen ? 1 : 0);
            if (!seen) return;
            int w = Mathf.Max(64, _camera.pixelWidth / 2), h = Mathf.Max(64, _camera.pixelHeight / 2);
            if (!_mirror || _mirror.width != w || _mirror.height != h)
            {
                if (_mirror) _mirror.Release();
                _mirror = new RenderTexture(w, h, 24, RenderTextureFormat.DefaultHDR) { name = "Floor mirror" };
            }
            if (!_mirrorCamera)
            {
                _mirrorCamera = new GameObject("Floor mirror camera").AddComponent<Camera>();
                _mirrorCamera.transform.SetParent(transform.parent, false);
                _mirrorCamera.enabled = false;
            }
            var c = _mirrorCamera;
            c.CopyFrom(_camera);
            c.rect = new Rect(0, 0, 1, 1); c.targetTexture = _mirror; c.depthTextureMode = DepthTextureMode.None; c.allowMSAA = false;
            c.cullingMask = ~(1 << 1);
            c.transform.position = new Vector3(p.x, -p.y, p.z);
            c.projectionMatrix = _camera.projectionMatrix;
            c.worldToCameraMatrix = _camera.worldToCameraMatrix * Matrix4x4.Scale(new Vector3(1, -1, 1));
            float shadows = QualitySettings.shadowDistance; int lod = QualitySettings.maximumLODLevel;
            QualitySettings.shadowDistance = 0; QualitySettings.maximumLODLevel = 1;   // simpler shapes are enough for a reflection
            GL.invertCulling = true;
            c.Render();
            GL.invertCulling = false;
            QualitySettings.shadowDistance = shadows; QualitySettings.maximumLODLevel = lod;
            Shader.SetGlobalTexture("_MirrorTex", _mirror);
        }

        private void OnRenderImage(RenderTexture source, RenderTexture target)
        {
            if (!_post) Awake();   // a copy made by the Scene view
            int n = 0, w = source.width / 2, h = source.height / 2;
            _post.SetFloat("_Exposure", Exposure);
            for (var from = source; n < Steps.Length && h > 8; n++, w /= 2, h /= 2)
            {
                Steps[n] = RenderTexture.GetTemporary(w, h, 0, RenderTextureFormat.DefaultHDR);
                Steps[n].filterMode = FilterMode.Bilinear;
                Graphics.Blit(from, Steps[n], _post, n == 0 ? 0 : 1);
                from = Steps[n];
            }
            for (int i = n - 1; i > 0; i--) Graphics.Blit(Steps[i], Steps[i - 1], _post, 2);
            _post.SetTexture("_Glow", Steps[0]); _post.SetFloat("_GlowPower", 0.09f);
            Graphics.Blit(source, target, _post, 3);
            for (int i = 0; i < n; i++) RenderTexture.ReleaseTemporary(Steps[i]);
        }
    }
}
