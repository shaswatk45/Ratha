using System.Collections.Generic;
using System.Linq;
using UnityEngine;
using UnityEngine.Rendering;

namespace Ratha
{
    /// <summary>
    /// The place itself: hall, yard, tower, range, hills, sky, light, weather and everything solid in it.
    /// Positions are kept in the coordinates of the base plan shared with the web version (x to the east, z to the range,
    /// headings anticlockwise from east); Place() turns them into Unity's.
    /// </summary>
    public sealed class BaseWorld
    {
        public const float HallX = 48, HallZ = 30, HallTop = 18;
        public static readonly Vector3 Pad = new Vector3(62, 0, 78), Tower = new Vector3(32, 19, 128);
        public const float RangeZ = 178;
        private static readonly Vector3 SunFall = new Vector3(-0.38f, -1, 0.3f);

        public struct Block { public float X0, X1, Z0, Z1, Top; }

        public readonly Transform Root, Hall, Yard, Vehicles;
        public readonly List<Block> Blocks = new List<Block>();
        public readonly Transform Crane, Trolley, Ropes, Hook, Radar;
        private readonly Renderer _slots, _flood, _beacons, _tips;
        private readonly GameObject _shafts;
        private readonly Light _sun;
        private float _time, _night, _storm, _inside = 1;
        private bool _wasFog;
        private Material _oldSky;
        private (Quaternion Turn, Color Color, float Power, float Strength, float Bias, float NormalBias) _oldSun;

        /// <summary>1 = night; the light changes over a few seconds.</summary>
        public float Night { get; set; }
        /// <summary>How thick the blowing dust should be, 0 to 1.</summary>
        public float Storm { get; set; }
        public bool Alarm { get; set; }
        public float Indoors => _inside;
        public float NightNow => _night;
        public float StormNow => _storm;

        // ---------- plan and Unity coordinates ----------
        public static Vector3 Place(float x, float y, float z) => new Vector3(x, y, -z);
        public static Vector3 Place(Vector3 plan) => new Vector3(plan.x, plan.y, -plan.z);
        public static Quaternion Heading(float a) => Quaternion.Euler(0, -a * Mathf.Rad2Deg, 0);
        /// <summary>Unit vector along a heading, in the plan.</summary>
        public static Vector3 Ahead(float a) => new Vector3(Mathf.Cos(a), 0, -Mathf.Sin(a));

        // ---------- ground ----------
        private static readonly float[] Field = Lattice(97);
        private static float[] Lattice(uint s)
        {
            var t = new float[4096];
            for (int i = 0; i < t.Length; i++) { s = unchecked(s * 1664525u + 1013904223u); t[i] = (float)(s / 4294967296.0); }
            return t;
        }
        private static float Cell(int x, int y) => Field[((y & 1023) * 64 + (x & 1023) * 7 + 1024 * 131) & 4095];
        private static float Noise(float px, float py)
        {
            float x = px + 512, y = py + 512; int x0 = Mathf.FloorToInt(x), y0 = Mathf.FloorToInt(y);
            float fx = x - x0, fy = y - y0, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), a = Cell(x0, y0), b = Cell(x0 + 1, y0), c = Cell(x0, y0 + 1), d = Cell(x0 + 1, y0 + 1);
            return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
        }
        private static float Smooth(float a, float b, float x) { float t = Mathf.Clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); }

        /// <summary>Height of the ground: the base is flat, the range rolls a little, hills close the view.</summary>
        public static float GroundY(float x, float z)
        {
            float dx = Mathf.Max(0, Mathf.Abs(x) - 152), dz = Mathf.Max(0, Mathf.Max(-78 - z, z - 192)), far = Mathf.Sqrt(dx * dx + dz * dz);
            if (far <= 0) return 0;
            float lane = (1 - Smooth(70, 130, Mathf.Abs(x))) * Smooth(150, 200, z) * (1 - Smooth(400, 470, z));
            float hill = Smooth(0, 190, far) * (8 + 46 * Noise(x * 0.0085f, z * 0.0085f) + 14 * Noise(x * 0.03f + 9, z * 0.03f)) + Smooth(0, 30, far) * 1.6f * Noise(x * 0.06f, z * 0.06f);
            float roll = Smooth(0, 40, far) * (3.4f * Noise(x * 0.022f + 40, z * 0.022f) + 0.7f * Noise(x * 0.09f, z * 0.09f));
            return hill * (1 - lane) + roll * lane;
        }

        /// <summary>Point and heading at a distance along the ring road.</summary>
        public static (float X, float Z, float A) RoadAt(float s)
        {
            const float x = 135, z0 = -60, z1 = 150, r = 34;
            float w = 2 * (x - r), h = z1 - z0 - 2 * r, q = Mathf.PI * r / 2, pi = Mathf.PI;
            s = Mathf.Repeat(s, 2 * (w + h) + 4 * q);
            (float, float, float) Line(float px, float pz, float a) => (px + Mathf.Cos(a) * s, pz + Mathf.Sin(a) * s, -a);
            (float, float, float) Bend(float cx, float cz, float a) { float t = a + s / r; return (cx + Mathf.Cos(t - pi / 2) * r, cz + Mathf.Sin(t - pi / 2) * r, -t); }
            if (s < w) return Line(-x + r, z0, 0); s -= w; if (s < q) return Bend(x - r, z0 + r, 0); s -= q;
            if (s < h) return Line(x, z0 + r, pi / 2); s -= h; if (s < q) return Bend(x - r, z1 - r, pi / 2); s -= q;
            if (s < w) return Line(x - r, z1, pi); s -= w; if (s < q) return Bend(-x + r, z1 - r, pi); s -= q;
            if (s < h) return Line(-x, z1 - r, pi * 1.5f); s -= h; return Bend(-x + r, z0 + r, pi * 1.5f);
        }

        // ---------- materials ----------
        public static Material Surface(float dust = 0.5f, string camo = null, bool twoSided = false, bool crew = false)
        {
            var m = New("Surface", "Base surface");
            m.SetFloat("_Dust", dust); m.SetFloat("_Cull", twoSided ? 0 : 2); m.SetFloat("_Crew", crew ? 1 : 0);
            if (camo == null) return m;
            var c = BaseModels.Plan["camo"][camo];
            ColorUtility.TryParseHtmlString(c[0].Str, out var b); ColorUtility.TryParseHtmlString(c[1].Str, out var d);
            m.SetFloat("_Camo", 1); m.SetColor("_CamoB", b); m.SetColor("_CamoC", d);
            return m;
        }
        public static Material Glow() => New("BaseGlow", "Base light");
        /// <summary>0 soft shadow, 1 headlamp beam, 2 marker beam, 3 rotor disc.</summary>
        public static Material Soft(int kind, Vector4 color, bool adds)
        {
            var m = New("BaseSoft", "Base see-through");
            m.SetFloat("_Kind", kind); m.SetVector("_Color", color);
            m.SetFloat("_Src", (float)(adds ? BlendMode.One : BlendMode.SrcAlpha)); m.SetFloat("_Dst", (float)(adds ? BlendMode.One : BlendMode.OneMinusSrcAlpha));
            return m;
        }
        private static Material New(string shader, string name) => new Material(Resources.Load<Shader>("Shaders/" + shader)) { name = name, enableInstancing = true, hideFlags = HideFlags.DontSave };

        private static MaterialPropertyBlock _block;
        /// <summary>Sets one object's colour (linear, may be brighter than 1) without giving it a material of its own.</summary>
        public static void Tint(Renderer r, Vector4 color) { _block ??= new MaterialPropertyBlock(); _block.Clear(); _block.SetVector("_Color", color); r.SetPropertyBlock(_block); }

        public static Transform Folder(Transform parent, string name) { var t = new GameObject(name).transform; t.SetParent(parent, false); return t; }
        public static Renderer Add(Transform parent, string name, Mesh mesh, Material mat, bool shadow = true)
        {
            var t = Folder(parent, name);
            var r = VehicleView.AddMesh(t.gameObject, mesh, mat);
            r.shadowCastingMode = shadow ? ShadowCastingMode.On : ShadowCastingMode.Off;
            r.lightProbeUsage = LightProbeUsage.Off; r.reflectionProbeUsage = ReflectionProbeUsage.Off;
            return r;
        }
        /// <summary>See-through things that the wet floor does not mirror.</summary>
        public static T NoMirror<T>(T r) where T : Component { r.gameObject.layer = 1; return r; }

        // ---------- building it ----------
        public BaseWorld(Transform root, Light sun)
        {
            (Root, _sun) = (root, sun);
            BaseModels.SetTextures();
            Hall = Folder(root, "Hall"); Yard = Folder(root, "Yard, tower and range"); Vehicles = Folder(root, "Vehicles");
            foreach (var b in BaseModels.Plan["blocks"].Items) Blocks.Add(new Block { X0 = b[0].F, X1 = b[1].F, Z0 = b[2].F, Z1 = b[3].F, Top = b[4].F });

            Material plain = Surface(0.5f), moving = Surface(0.3f), glow = Glow();
            Renderer Lamps(Transform to, string part, string name) => Add(to, name, BaseModels.Mesh(part), glow, false);
            Add(Hall, "Walls and roof", BaseModels.Mesh("building"), plain, false);
            Add(Hall, "Benches, crates and drums", BaseModels.Mesh("props"), plain);
            Tint(Lamps(Hall, "lamps", "Hall lamps"), new Vector4(5, 3.9f, 2.3f, 1));
            _slots = Lamps(Hall, "slots", "Roof lights"); _beacons = Lamps(Hall, "beacons", "Alarm lights");
            Add(Yard, "Buildings, fences and lamp posts", BaseModels.Mesh("outside"), Surface(0.6f));
            Add(Yard, "Call posts", BaseModels.Mesh("posts"), moving);
            _flood = Lamps(Yard, "flood", "Yard lamps"); _tips = Lamps(Yard, "tips", "Warning lights");

            Crane = Add(Hall, "Crane", BaseModels.Mesh("crane"), moving).transform; Trolley = Add(Hall, "Crane trolley", BaseModels.Mesh("trolley"), moving).transform;
            Ropes = Add(Hall, "Crane ropes", BaseModels.Mesh("ropes"), moving).transform; Hook = Add(Hall, "Crane hook", BaseModels.Mesh("hook"), moving).transform;
            Radar = Add(Yard, "Radar", BaseModels.Mesh("radar"), Surface(0.3f, twoSided: true)).transform; Radar.localPosition = Place(112, 9, 50);

            BuildFloor(); BuildGround(); BuildPlants(); BuildFlags(moving);
            _shafts = Folder(Hall, "Sunlight through the roof").gameObject;
            for (int i = 0; i < 5; i++) BuildShaft(-32 + i * 16);
        }

        private void BuildFloor()
        {
            var m = Grid("Hall floor", 1, 1, (u, v) => Place((u - 0.5f) * 2 * HallX, 0, (v - 0.5f) * 2 * HallZ + 0));
            Add(Hall, "Floor", m, new Material(Resources.Load<Shader>("Shaders/BaseFloor")) { hideFlags = HideFlags.DontSave }, false);
        }

        private void BuildGround()
        {
            var m = Grid("Ground", 150, 150, (u, v) => { float x = (u - 0.5f) * 900, z = 150 + (v - 0.5f) * 900; return Place(x, GroundY(x, z), z); });
            Add(Yard, "Ground and hills", m, new Material(Resources.Load<Shader>("Shaders/BaseGround")) { hideFlags = HideFlags.DontSave }, false);
        }

        /// <summary>A sheet of nx by nz cells facing up; `at` gives the place for 0..1 along the plan's x and z.</summary>
        private static Mesh Grid(string name, int nx, int nz, System.Func<float, float, Vector3> at)
        {
            var v = new Vector3[(nx + 1) * (nz + 1)]; var uv = new Vector2[v.Length]; var t = new int[nx * nz * 6];
            for (int j = 0, i = 0; j <= nz; j++) for (int k = 0; k <= nx; k++, i++) { uv[i] = new Vector2(k / (float)nx, j / (float)nz); v[i] = at(uv[i].x, uv[i].y); }
            for (int j = 0, i = 0; j < nz; j++) for (int k = 0; k < nx; k++)
            {
                int a = j * (nx + 1) + k, b = a + nx + 1;
                t[i++] = a; t[i++] = a + 1; t[i++] = b; t[i++] = a + 1; t[i++] = b + 1; t[i++] = b;
            }
            var m = new Mesh { name = name, vertices = v, uv = uv, triangles = t, hideFlags = HideFlags.DontSave };
            m.RecalculateNormals(); m.RecalculateBounds();
            return m;
        }

        private void BuildPlants()
        {
            var mat = Surface(0.8f);
            foreach (var kind in new[] { "bush", "rock" })
            {
                // joined by area, so what is behind the visitor is not drawn
                foreach (var area in BaseModels.Plan["plants"][kind].Items.GroupBy(p => (p[0].F > 0, p[2].F > 60)))
                {
                    var joined = BaseModels.Join(kind, area.Select(p => (Place(p[0].F, p[1].F, p[2].F), -p[3].F * Mathf.Rad2Deg, p[4].F)));
                    Add(Yard, kind == "bush" ? "Scrub" : "Rocks", joined, mat, false);
                }
            }
        }

        private void BuildFlags(Material pole)
        {
            var cloth = Grid("Flag", 26, 6, (u, v) => new Vector3(u, 0, v));
            cloth.vertices = cloth.uv.Select(p => new Vector3(p.x, (p.y - 0.5f) * 0.62f, 0)).ToArray();
            cloth.bounds = new Bounds(new Vector3(0.5f, 0, 0), new Vector3(1.2f, 0.9f, 0.6f));
            var mat = new Material(Resources.Load<Shader>("Shaders/BaseFlag")) { mainTexture = Resources.Load<Texture2D>("Base/flag"), hideFlags = HideFlags.DontSave };
            var rod = BaseModels.Shape(PrimitiveType.Cylinder, new Color32(0x9A, 0x96, 0x8A, 255), 0.4f, 0.7f, 0);
            foreach (var (x, z, s, h) in new[] { (-16f, 40f, 5f, 17f), (16, 40, 5, 17), (0, 56, 9, 27), (-16, 60, 4, 13), (16, 60, 4, 13) })
            {
                var stand = Add(Yard, "Flag pole", rod, pole).transform;
                stand.localPosition = Place(x, h / 2, z); stand.localScale = new Vector3(0.16f, h / 2, 0.16f);
                var f = Add(Yard, "Flag", cloth, mat).transform;
                f.localPosition = Place(x + 0.08f, h - s * 0.33f, z); f.localScale = new Vector3(s, s, s * 0.8f);
            }
        }

        private void BuildShaft(float x)
        {
            Vector3 At(int i, float y) { float k = HallTop - y; return Place(x + (i % 2 == 0 ? -2.5f : 2.5f) + SunFall.x * k, y, (i / 2 == 0 ? -27 : 14) + SunFall.z * k); }
            var v = new Vector3[8];
            for (int i = 0; i < 4; i++) { v[i] = At(i, 0); v[i + 4] = At(i, HallTop); }
            // corners: bit 0 = east, bit 1 = towards the door, bit 2 = top; faces turned outwards in Unity's axes
            var m = new Mesh { name = "Shaft", vertices = v, triangles = new[] { 0, 1, 2, 1, 3, 2, 4, 6, 5, 5, 6, 7, 0, 4, 1, 1, 4, 5, 2, 3, 6, 3, 7, 6, 0, 2, 4, 2, 6, 4, 1, 5, 3, 3, 5, 7 }, hideFlags = HideFlags.DontSave };
            m.RecalculateBounds();
            var mat = New("BaseShaft", "Shaft of light"); mat.SetFloat("_X", x);
            NoMirror(Add(_shafts.transform, "Shaft", m, mat, false));
        }

        // ---------- light and weather ----------
        /// <summary>Takes over the sun and sky; End gives them back to the other pages.</summary>
        public void Begin()
        {
            BaseModels.SetTextures();
            _oldSky = RenderSettings.skybox; _wasFog = RenderSettings.fog;
            _oldSun = (_sun.transform.rotation, _sun.color, _sun.intensity, _sun.shadowStrength, _sun.shadowBias, _sun.shadowNormalBias);
            RenderSettings.fog = false;
            RenderSettings.skybox = _sky ? _sky : _sky = new Material(Resources.Load<Shader>("Shaders/BaseSky")) { hideFlags = HideFlags.DontSave };
            _sun.transform.rotation = Quaternion.LookRotation(Place(SunFall));
            _sun.shadowStrength = 1; _sun.shadowBias = 0.03f; _sun.shadowNormalBias = 0.4f;
            Headlamps(Vector3.zero, Vector3.right, 0); Scan(null);   // the editor keeps these from the last time Play was pressed
            Tick(0, new Vector3(0, 2, 10));   // changes the sun, so only after its old values are stored
        }
        private Material _sky;
        public void End()
        {
            RenderSettings.skybox = _oldSky; RenderSettings.fog = _wasFog;
            _sun.transform.rotation = _oldSun.Turn; _sun.color = _oldSun.Color; _sun.intensity = _oldSun.Power;
            _sun.shadowStrength = _oldSun.Strength; _sun.shadowBias = _oldSun.Bias; _sun.shadowNormalBias = _oldSun.NormalBias;
        }

        /// <summary>One frame of light: time of day, dust, and the eye getting used to the hall or to daylight. `eye` in plan coordinates.</summary>
        public void Tick(float dt, Vector3 eye)
        {
            _time += dt;
            _night += (Night - _night) * (1 - Mathf.Exp(-dt * 0.9f)); _storm += (Storm - _storm) * (1 - Mathf.Exp(-dt * 0.45f));
            bool isIn = Mathf.Abs(eye.x) < HallX && Mathf.Abs(eye.z) < HallZ && eye.y < HallTop;
            float want = isIn ? 1 - 0.55f * Smooth(10, 30, eye.z) * (Mathf.Abs(eye.x) < 22 ? 1 : 0) : 0;
            _inside += (want - _inside) * (1 - Mathf.Exp(-dt * 1.6f));

            BaseLook.Exposure = Mathf.Lerp(Mathf.Lerp(0.42f, 1.5f, _night), 1.12f, _inside);
            Vector3 fog = Vector3.Lerp(new Vector3(0.80f, 0.68f, 0.50f), new Vector3(0.045f, 0.05f, 0.036f), _night);
            fog = Vector3.Lerp(fog, new Vector3(0.36f, 0.30f, 0.215f), _inside * 0.55f * (1 - _night));
            fog = Vector3.Lerp(fog, new Vector3(0.434f, 0.254f, 0.098f), 0.9f * _storm * (1 - 0.8f * _night));
            Shader.SetGlobalVector("_FogC", new Vector4(fog.x, fog.y, fog.z, Mathf.Lerp(0.0026f, 0.0048f, _inside) + 0.03f * _storm));
            Shader.SetGlobalFloat("_Dusty", _storm * 0.94f);
            Shader.SetGlobalFloat("_BaseTime", _time); Shader.SetGlobalFloat("_Night", _night);
            Shader.SetGlobalFloat("_EnvPower", Mathf.Lerp(0.36f, 0.55f, Mathf.Max(_inside, _night)));
            Shader.SetGlobalVector("_Pool", new Vector4(-7, 13, 7, 26));
            Shader.SetGlobalVector("_ToSun", -SunFall.normalized);
            Shader.SetGlobalVector("_Rim", new Vector4(0.55f, 0.35f, 0.16f));
            Shader.SetGlobalVector("_Lit", Vector4.Lerp(new Vector4(2.1f, 1.9f, 1.55f), new Vector4(0.10f, 0.11f, 0.09f), _night) * Mathf.Lerp(1, 0.5f, _inside));
            float shafts = (1 - _night) * Smooth(0.02f, 0.4f, _inside);
            Shader.SetGlobalFloat("_Shafts", shafts); if (_shafts.activeSelf != shafts > 0.02f) _shafts.SetActive(shafts > 0.02f);

            if (_sun)
            {
                _sun.color = Color.Lerp(new Color32(0xFF, 0xDC, 0xAB, 255), new Color32(0xB9, 0xC4, 0xA6, 255), _night);
                _sun.intensity = Mathf.LinearToGammaSpace(Mathf.Lerp(2.07f, 0.10f, _night));   // Unity reads the intensity as a gamma value
            }
            Tint(_slots, new Vector4(1, 0.87f, 0.62f, 1) * (5 * (1 - _night) + 0.02f));
            Tint(_flood, new Vector4(1, 0.74f, 0.34f, 1) * (0.3f + 6 * _night));
            Tint(_beacons, new Vector4(1, 0.13f, 0.05f, 1) * (Alarm ? 0.3f + 9 * Mathf.Max(0, Mathf.Sin(_time * 7)) : 0.12f));
            Tint(_tips, new Vector4(1, 0.16f, 0.08f, 1) * (0.4f + 5 * Mathf.Max(0, Mathf.Sin(_time * 2.4f)) * (0.4f + _night)));
            Radar.localRotation = Heading(_time * 0.7f);
        }

        /// <summary>The lamps of the vehicle being driven light what is in front of it; power 0 switches them off.</summary>
        public static void Headlamps(Vector3 at, Vector3 dir, float power)
        {
            Shader.SetGlobalVector("_LampP", at); Shader.SetGlobalVector("_LampD", dir); Shader.SetGlobalVector("_LampC", new Vector4(1, 0.84f, 0.6f) * power);
        }
        /// <summary>The inspection drone's line of light on a vehicle; null switches it off.</summary>
        public static void Scan(Vector3? at) => Shader.SetGlobalVector("_Scan", at is Vector3 p ? new Vector4(p.x, p.y, p.z, 1) : Vector4.zero);
    }
}
