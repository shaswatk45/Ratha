using System.Collections.Generic;
using System.Linq;
using UnityEngine;

namespace Ratha
{
    /// <summary>
    /// A vehicle on the command base. Turret, gun, hatch, engine deck and lamps can be moved in the Inspector too, also
    /// without pressing Play. Far away it is drawn in two simpler forms (Unity's LOD Group).
    /// </summary>
    [ExecuteAlways, SelectionBase]
    public sealed class Machine : MonoBehaviour
    {
        [Range(-180, 180)] public float Turret;
        [Range(-6, 17)] public float Gun;
        [Range(0, 1)] public float Hatch, EngineDeck, Lights;

        public string Type { get; private set; }
        /// <summary>Fleet number in the backend (B02), or null for vehicles that only belong to the base.</summary>
        public string FleetId { get; set; }
        /// <summary>Name shown to the visitor.</summary>
        public string Label => Info?["name"].Str ?? name;
        /// <summary>What the backend last said about this vehicle.</summary>
        public Node Info { get; set; }
        /// <summary>Share of its power the vehicle still has; follows the AI's verdict.</summary>
        public float Limp => Info == null || Info["status"].Str == "FMC" ? 1 : Info["status"].Str == "PMC" ? 0.75f : 0.35f;

        // place in the base plan, and how it moves
        internal float X, Z, A, V, Turn, Recoil, HalfLength, HalfWidth, AimTurret, AimGun, AimLights;
        internal bool Engine;
        internal Vector3 Home;     // x, heading, z where it was parked

        private readonly Dictionary<string, Transform> _nodes = new Dictionary<string, Transform>();
        private Transform _farTurret;
        private Renderer _lamps, _tail, _beams;
        private float _shown = -1;

        private static readonly Dictionary<string, (Material Body, Material Cloth, Mesh Front, Mesh Rear, Mesh Beam)> Kits = new Dictionary<string, (Material, Material, Mesh, Mesh, Mesh)>();
        private static Material _glow, _beam, _shadow;
        private static Mesh _quad;

        public static Machine Create(string type, Transform parent, string name, float x, float z, float a)
        {
            var m = BaseWorld.Folder(parent, name).gameObject.AddComponent<Machine>();
            m.Type = type;
            (m.HalfLength, m.HalfWidth) = type == "MBT" ? (3.95f, 1.95f) : type == "APC" ? (4.05f, 1.75f) : (4.3f, 1.45f);
            m.Build();
            (m.X, m.Z, m.A) = (x, z, a);
            m.Home = new Vector3(x, a, z);
            m.Settle();
            return m;
        }

        /// <summary>Back to where it stood at the start.</summary>
        public void Park() { (X, A, Z) = (Home.x, Home.y, Home.z); V = Turn = 0; Settle(); }

        // ---------- building ----------
        private static (Material Body, Material Cloth, Mesh Front, Mesh Rear, Mesh Beam) Kit(string type)
        {
            if (Kits.TryGetValue(type, out var k) && k.Body) return k;
            var lamps = BaseModels.Plan["lamps"][type];
            Vector4[] At(string end) => lamps[end].Items.Select(l => new Vector4(l[0].F, l[1].F, -l[2].F, l[3].F)).ToArray();
            k = (BaseWorld.Surface(1, type), BaseWorld.Surface(1, twoSided: true), Discs(At("front"), 1), Discs(At("rear"), -1), Cones(At("front")));
            return Kits[type] = k;
        }

        private static Mesh Discs(Vector4[] lamps, int side)
        {
            const int n = 14;
            var v = new List<Vector3>(); var t = new List<int>();
            foreach (var l in lamps)
            {
                int c = v.Count; v.Add(new Vector3(l.x, l.y, l.z));
                for (int i = 0; i < n; i++) { float a = i * Mathf.PI * 2 / n; v.Add(new Vector3(l.x, l.y + Mathf.Sin(a) * l.w, l.z + Mathf.Cos(a) * l.w)); t.AddRange(new[] { c, c + 1 + i, c + 1 + (i + 1) % n }); }
            }
            return new Mesh { name = side > 0 ? "Headlamps" : "Tail lamps", vertices = v.ToArray(), colors32 = Enumerable.Repeat(new Color32(255, 255, 255, 255), v.Count).ToArray(), triangles = t.ToArray(), hideFlags = HideFlags.DontSave };
        }

        private static Mesh Cones(Vector4[] lamps)
        {
            const int n = 16;
            var v = new List<Vector3>(); var uv = new List<Vector2>(); var t = new List<int>();
            foreach (var l in lamps)
                for (int i = 0; i <= n; i++)
                {
                    float a = i * Mathf.PI * 2 / n; var ring = new Vector3(0, Mathf.Sin(a), Mathf.Cos(a)); int c = v.Count;
                    v.Add(new Vector3(l.x, l.y, l.z) + ring * l.w * 0.8f); uv.Add(new Vector2(0, 1));
                    v.Add(new Vector3(l.x + 9, l.y - 0.7f, l.z) + ring * 1.5f); uv.Add(new Vector2(0, 0));
                    if (i < n) t.AddRange(new[] { c, c + 1, c + 2, c + 2, c + 1, c + 3 });
                }
            var m = new Mesh { name = "Beams", vertices = v.ToArray(), uv = uv.ToArray(), triangles = t.ToArray(), hideFlags = HideFlags.DontSave };
            m.RecalculateNormals(); m.RecalculateBounds();
            return m;
        }

        private void Build()
        {
            var kit = Kit(Type);
            _glow = _glow ? _glow : BaseWorld.Glow();
            _beam = _beam ? _beam : BaseWorld.Soft(1, Vector4.one, adds: true);
            _shadow = _shadow ? _shadow : BaseWorld.Soft(0, new Vector4(0.03f, 0.025f, 0.018f, 0.72f), adds: false);
            var detail = new List<Renderer>();
            Renderer Part(string part, string label, Transform parent, Material mat)
            {
                var r = BaseWorld.Add(parent, label, BaseModels.Mesh(Type + "." + part), mat);
                r.transform.localPosition = BaseModels.Pivot(Type + "." + part);
                _nodes[part] = r.transform; detail.Add(r);
                return r;
            }
            foreach (var (part, label) in new[] { ("hull", "Hull"), ("running", "Running gear"), ("turret", Type == "APC" ? "Weapon station" : "Turret"), ("gun", "Main gun"), ("hatch", "Driver's hatch"), ("deckL", "Engine deck, left"), ("deckR", "Engine deck, right"), ("cloth0", "Canvas cover") })
                if (BaseModels.Has(Type + "." + part)) Part(part, label, transform, part == "cloth0" ? kit.Cloth : kit.Body);
            if (_nodes.TryGetValue("gun", out var gun)) gun.SetParent(_nodes["turret"], true);   // the gun turns with the turret

            var middle = new List<Renderer> { BaseWorld.Add(transform, "Body, simple", BaseModels.Mesh(Type + ".farBody"), kit.Body) };
            if (BaseModels.Has(Type + ".farTurret"))
            {
                middle.Add(BaseWorld.Add(transform, "Turret, simple", BaseModels.Mesh(Type + ".farTurret"), kit.Body));
                _farTurret = middle[1].transform; _farTurret.localPosition = BaseModels.Pivot(Type + ".farTurret");
            }
            var far = BaseWorld.Add(transform, "Whole vehicle, distant", BaseModels.Mesh(Type + ".distant"), kit.Body);
            var lod = gameObject.AddComponent<LODGroup>();
            lod.SetLODs(new[] { new LOD(0.22f, detail.ToArray()), new LOD(0.05f, middle.ToArray()), new LOD(0.004f, new[] { far }) });
            lod.RecalculateBounds();

            _lamps = BaseWorld.Add(transform, "Headlamps", kit.Front, _glow, false); _tail = BaseWorld.Add(transform, "Tail lamps", kit.Rear, _glow, false);
            _beams = BaseWorld.NoMirror(BaseWorld.Add(transform, "Headlamp beams", kit.Beam, _beam, false));
            if (!_quad)
            {
                _quad = new Mesh { name = "Soft shadow", vertices = new[] { new Vector3(-0.5f, 0, -0.5f), new Vector3(0.5f, 0, -0.5f), new Vector3(-0.5f, 0, 0.5f), new Vector3(0.5f, 0, 0.5f) }, uv = new[] { Vector2.zero, Vector2.right, Vector2.up, Vector2.one }, triangles = new[] { 0, 2, 1, 1, 2, 3 }, hideFlags = HideFlags.DontSave };
                _quad.RecalculateNormals();
            }
            var shade = BaseWorld.NoMirror(BaseWorld.Add(transform, "Soft shadow", _quad, _shadow, false)).transform;
            shade.localPosition = Vector3.up * 0.03f; shade.localScale = new Vector3(HalfLength * 2 + 1.6f, 1, HalfWidth * 2 + 1.2f);

            var box = gameObject.AddComponent<BoxCollider>();
            box.center = new Vector3(0, 1.4f, 0); box.size = new Vector3(HalfLength * 2, 2.8f, HalfWidth * 2);
            Show();
        }

        // ---------- moving ----------
        /// <summary>Puts the vehicle on the ground at its place in the plan, tilted as the ground is.</summary>
        public void Settle()
        {
            float c = Mathf.Cos(A), s = -Mathf.Sin(A);
            Vector3 At(float ahead, float right) { float x = X + c * ahead - s * right, z = Z + s * ahead + c * right; return BaseWorld.Place(x, BaseWorld.GroundY(x, z), z); }
            Vector3 front = At(HalfLength * 0.7f, 0), back = At(-HalfLength * 0.7f, 0), right2 = At(0, HalfWidth), left = At(0, -HalfWidth);
            var up = Vector3.Cross(front - back, right2 - left); if (up.y < 0) up = -up;
            transform.localPosition = new Vector3(X, (front.y + back.y + right2.y + left.y) / 4, -Z);
            transform.localRotation = Quaternion.LookRotation(front - back, up) * Quaternion.Euler(0, -90, 0);   // the models face +x
        }

        /// <summary>One frame: turret, gun and lamps go where they were told, at the speed their drives allow.</summary>
        public void Tick(float dt)
        {
            Turret = Mathf.DeltaAngle(0, Mathf.MoveTowardsAngle(Turret, AimTurret, 34 * dt));
            Gun = Mathf.MoveTowards(Gun, AimGun, 12 * dt);
            Lights = Mathf.MoveTowards(Lights, AimLights, 6 * dt);
            Recoil = Mathf.Max(0, Recoil - dt * 1.6f);
            Show();
        }

        private void OnValidate() { if (_lamps) Show(); }

        private void Show()
        {
            var turn = Quaternion.Euler(0, -Turret, 0);
            if (_nodes.TryGetValue("turret", out var t)) { t.localRotation = turn; if (_farTurret) _farTurret.localRotation = turn; }
            if (_nodes.TryGetValue("gun", out var g))
            {
                g.localRotation = Quaternion.Euler(0, 0, Gun);
                g.localPosition = BaseModels.Pivot(Type + ".gun") - BaseModels.Pivot(Type + ".turret") + Vector3.left * (0.45f * Recoil * Recoil);
            }
            if (_nodes.TryGetValue("hatch", out var h)) h.localRotation = Quaternion.Euler(0, 0, 100 * Hatch);
            if (_nodes.TryGetValue("deckL", out var l)) { l.localRotation = Quaternion.Euler(109 * EngineDeck, 0, 0); _nodes["deckR"].localRotation = Quaternion.Euler(-109 * EngineDeck, 0, 0); }
            if (Lights == _shown) return;
            _shown = Lights;
            BaseWorld.Tint(_lamps, new Vector4(1, 0.82f, 0.5f, 1) * (0.16f + 7 * Lights)); BaseWorld.Tint(_tail, new Vector4(1, 0.03f, 0.01f, 1) * (0.1f + 3 * Lights));
            _beams.enabled = Lights > 0.02f; BaseWorld.Tint(_beams, new Vector4(0.5f, 0.42f, 0.29f, 1) * Lights);
        }

        /// <summary>Where the muzzle is and where it points, in plan coordinates.</summary>
        public (Vector3 At, Vector3 Dir) Muzzle()
        {
            var t = _nodes.TryGetValue("gun", out var g) ? g : _nodes.TryGetValue("turret", out var u) ? u : transform;
            return (BaseWorld.Place(t.TransformPoint(new Vector3(4.85f, 0.14f, 0))), BaseWorld.Place(t.TransformDirection(new Vector3(1, 0.03f, 0)).normalized));
        }

        /// <summary>A point of the vehicle (x ahead, y up, z right) in plan coordinates.</summary>
        public Vector3 Point(float ahead, float up, float right) => BaseWorld.Place(transform.TransformPoint(new Vector3(ahead, up, -right)));
        public Vector3 Exhaust => Type == "MBT" ? Point(-3.95f, 1.15f, 0.5f) : Type == "APC" ? Point(-3.7f, 2.1f, -1) : Point(1.25f, 3.25f, -1.05f);
        /// <summary>Where the engine is: the flames of the fire drill come out here.</summary>
        public Vector3 EngineBay => Type == "MBT" ? Point(-2.3f, 1.95f, 0) : Point(2.2f, 2.05f, 0);
    }
}
