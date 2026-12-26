using System.Collections.Generic;
using UnityEngine;

namespace Ratha
{
    /// <summary>
    /// Smoke, dust, fire, sparks and explosions. A particle is written once, at birth; the graphics card works out where it
    /// is from its age (BaseFx.shader), so hundreds cost almost nothing. All positions are plan coordinates.
    /// </summary>
    public sealed class BaseFx
    {
        private sealed class Cloud
        {
            private readonly Mesh _mesh;
            private readonly Vector3[] _at, _speed; private readonly Vector4[] _life, _tint;
            private readonly int _max; private int _next; private bool _dirty;

            public Cloud(Transform parent, string name, int max, bool hot)
            {
                _max = max; int n = max * 4;
                _at = new Vector3[n]; _speed = new Vector3[n]; _life = new Vector4[n]; _tint = new Vector4[n];
                var uv = new Vector2[n]; var t = new int[max * 6];
                for (int i = 0; i < max; i++)
                {
                    for (int k = 0; k < 4; k++) { uv[i * 4 + k] = new Vector2(k % 2 - 0.5f, k / 2 - 0.5f); _life[i * 4 + k] = new Vector4(-999, 1); }
                    int a = i * 4, b = i * 6; t[b] = a; t[b + 1] = a + 2; t[b + 2] = a + 1; t[b + 3] = a + 1; t[b + 4] = a + 2; t[b + 5] = a + 3;
                }
                _mesh = new Mesh { name = name, vertices = _at, uv = uv, triangles = t, hideFlags = HideFlags.DontSave };
                _mesh.MarkDynamic();
                _dirty = true;
                var m = new Material(Resources.Load<Shader>("Shaders/BaseFx")) { hideFlags = HideFlags.DontSave };
                if (hot) { m.SetFloat("_Hot", 1); m.SetFloat("_Src", 1); m.SetFloat("_Dst", 1); m.renderQueue++; }
                BaseWorld.NoMirror(BaseWorld.Add(parent, name, _mesh, m, false));
            }

            public void Add(float now, Vector3 p, Vector3 v, float length, float size0, float size1, Vector3 color, float fall)
            {
                int i = _next * 4; _next = (_next + 1) % _max; _dirty = true;
                p = BaseWorld.Place(p); v = BaseWorld.Place(v);
                for (int k = i; k < i + 4; k++) { _at[k] = p; _speed[k] = v; _life[k] = new Vector4(now, length, size0, size1); _tint[k] = new Vector4(color.x, color.y, color.z, fall); }
            }

            public void Flush()
            {
                if (!_dirty) return;
                _dirty = false;
                _mesh.SetVertices(_at); _mesh.SetNormals(_speed); _mesh.SetTangents(_life); _mesh.SetUVs(1, _tint);
                _mesh.bounds = new Bounds(Vector3.zero, Vector3.one * 4000);
            }
        }

        private sealed class Flash { public Transform T; public Renderer R; public float Age, Length, Size; }

        private readonly Cloud _soft, _hot;
        private readonly Transform _root; private readonly Material _glow; private readonly Mesh _ball;
        private readonly List<Flash> _flashes = new List<Flash>();
        private float _now;

        private static readonly Vector3 Sand = new Vector3(0.50f, 0.38f, 0.24f);

        public BaseFx(Transform parent, bool rich)
        {
            _root = BaseWorld.Folder(parent, "Smoke, dust and fire");
            _soft = new Cloud(_root, "Smoke and dust", rich ? 1600 : 800, false); _hot = new Cloud(_root, "Fire and sparks", rich ? 1000 : 500, true);
            _glow = BaseWorld.Glow(); _ball = BaseModels.Shape(PrimitiveType.Sphere, Color.white, 1, 0, 0);
        }

        private static float R(float a) => Random.Range(-a, a);
        private static Vector3 V(float x, float y, float z) => new Vector3(x, y, z);
        private void Soft(Vector3 p, Vector3 v, float length, float s0, float s1, Vector3 c, float fall) => _soft.Add(_now, p, v, length, s0, s1, c, fall);
        private void Hot(Vector3 p, Vector3 v, float length, float s0, float s1, Vector3 c, float fall) => _hot.Add(_now, p, v, length, s0, s1, c, fall);

        public void Tick(float dt)
        {
            _now += dt;
            _soft.Flush(); _hot.Flush();
            for (int i = _flashes.Count - 1; i >= 0; i--)
            {
                var f = _flashes[i]; f.Age += dt; float k = f.Age / f.Length;
                if (k >= 1) { Object.Destroy(f.T.gameObject); _flashes.RemoveAt(i); continue; }
                f.T.localScale = Vector3.one * (2 * f.Size * (0.4f + k)); BaseWorld.Tint(f.R, V(9, 5, 2) * ((1 - k) * (1 - k)));
            }
        }

        public void Dust(Vector3 p, float power = 1, float vx = 0, float vz = 0) => Soft(p + V(R(0.5f), 0.15f, R(0.5f)), V(vx + R(0.8f), Random.Range(0.5f, 1.4f), vz + R(0.8f)), Random.Range(2.2f, 3.8f), 0.8f * power, 4.2f * power, Sand, 0.05f);
        public void Exhaust(Vector3 p, float dark = 0) => Soft(p, V(R(0.3f), Random.Range(1.2f, 1.7f), R(0.3f)), 1.8f + dark, 0.25f + 0.2f * dark, 1.4f + 1.4f * dark, V(0.13f, 0.12f, 0.105f) * (1 - 0.6f * dark), 0.25f);
        public void Smoke(Vector3 p, float power = 1) => Soft(p + V(R(0.3f), 0, R(0.3f)), V(R(0.5f), Random.Range(1.6f, 2.6f), R(0.5f)), 3.6f, 0.7f * power, 4 * power, V(0.075f, 0.07f, 0.065f), 0.35f);
        public void Fire(Vector3 p, float power = 1) => Hot(p + V(R(0.45f * power), R(0.1f), R(0.45f * power)), V(R(0.25f), Random.Range(1.5f, 2.9f), R(0.25f)), Random.Range(0.55f, 0.95f), 1.1f * power, 0.25f * power, V(2.6f, 0.95f, 0.18f), 0.8f);
        public void Foam(Vector3 p, Vector3 d) => Soft(p, d * Random.Range(9f, 19) + V(R(1.3f), R(1.1f), R(1.3f)), 0.8f, 0.12f, 1.25f, V(0.5f, 0.51f, 0.52f), -0.6f);
        public void Streak(Vector3 p, float vx) => Soft(p, V(vx, R(0.4f), R(2)), 1.6f, 2.5f, 7, V(0.55f, 0.40f, 0.24f), 0);

        public void Sparks(Vector3 p, int n = 5)
        {
            for (int i = 0; i < n; i++) Hot(p, V(R(2.6f), Random.Range(1f, 4), R(2.6f)), Random.Range(0.35f, 0.8f), 0.05f, 0.02f, V(5, 3.2f, 1.3f), -7);
            Hot(p, Vector3.zero, 0.07f, 0.8f, 0.5f, V(2.2f, 2.8f, 3.6f), 0);
        }

        public void Burst(Vector3 p, float size, float length = 0.16f)
        {
            var r = BaseWorld.NoMirror(BaseWorld.Add(_root, "Flash", _ball, _glow, false));
            r.transform.localPosition = BaseWorld.Place(p); r.transform.localScale = Vector3.zero;
            _flashes.Add(new Flash { T = r.transform, R = r, Size = size, Length = length });
        }

        /// <summary>Muzzle blast along d.</summary>
        public void Shot(Vector3 p, Vector3 d)
        {
            Burst(p, 0.9f, 0.09f);
            for (int i = 0; i < 16; i++) { float k = Random.Range(3f, 16); Soft(p + d, d * k + V(R(2), 0.5f + R(1), R(2)), Random.Range(1.6f, 2.6f), 0.9f, 4.2f, V(0.52f, 0.47f, 0.40f), 0.2f); }
            for (int i = 0; i < 10; i++) Hot(p, d * 22 + V(R(3), R(3), R(3)), 0.18f, 1.6f, 0.4f, V(6, 3, 0.9f), 0);
            for (int i = 0; i < 12; i++) { float a = i / 12f * 6.283f; Soft(V(p.x, 0.2f + BaseWorld.GroundY(p.x, p.z), p.z), V(Mathf.Cos(a) * 7, 0.6f, Mathf.Sin(a) * 7), 1.9f, 1.2f, 5, Sand, 0); }
        }

        public void Explosion(Vector3 p, float power = 1)
        {
            Burst(p, 4 * power, 0.2f);
            for (int i = 0; i < 26; i++) Soft(p + V(R(1), 0.4f, R(1)), V(R(7 * power), 3 + Random.value * 13 * power, R(7 * power)), Random.Range(2.4f, 4.4f), 1.8f * power, 8 * power, i % 3 > 0 ? V(0.42f, 0.32f, 0.2f) : V(0.1f, 0.09f, 0.08f), -1.2f);
            for (int i = 0; i < 22; i++) Hot(p + V(0, 0.5f, 0), V(R(9 * power), 3 + Random.value * 10 * power, R(9 * power)), Random.Range(0.4f, 1.1f), 2.4f * power, 0.4f, V(5, 2.1f, 0.5f), -5);
        }
    }
}
