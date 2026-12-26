using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using UnityEngine;
using UnityEngine.Rendering;

namespace Ratha
{
    /// <summary>
    /// A vehicle built from Resources/Models/{type}.bytes (see ml/export-unity.mjs for the format).
    /// Every serviceable part is a separate, pickable object. Supports exploded view, see-through hull,
    /// health heat-map, highlighting and part removal.
    /// </summary>
    public sealed class VehicleView : MonoBehaviour
    {
        // ---------- shared mesh data, loaded once per vehicle type ----------
        private sealed class MeshDef
        {
            public string Comp, Part;
            public Color Color;
            public float Smooth, Metal;
            public bool TwoSided;
            public Mesh Mesh, Lines;
        }

        private sealed class Model
        {
            public Matrix4x4 PowerPack = Matrix4x4.identity;
            public readonly Dictionary<string, Vector3> Explode = new Dictionary<string, Vector3>();
            public readonly List<MeshDef> Meshes = new List<MeshDef>();
            public Mesh Merged, MergedLines;   // one-piece version for the fleet yard
        }

        private static readonly Dictionary<string, Model> Models = new Dictionary<string, Model>();

        private static Model Load(string type)
        {
            if (Models.TryGetValue(type, out var m)) return m;
            m = Models[type] = new Model();
            using var r = new BinaryReader(new MemoryStream(Resources.Load<TextAsset>("Models/" + type).bytes));
            string Str() => Encoding.ASCII.GetString(r.ReadBytes(r.ReadByte()));
            Vector3 Vec() => new Vector3(r.ReadSingle(), r.ReadSingle(), r.ReadSingle());
            Vector3 Millimetres() => new Vector3(r.ReadInt16(), r.ReadInt16(), r.ReadInt16()) / 1000f;

            for (int row = 0; row < 3; row++) { var v = Vec(); m.PowerPack.SetRow(row, v); }
            for (int n = r.ReadByte(); n > 0; n--) { var id = Str(); m.Explode[id] = Vec(); }
            for (int n = r.ReadUInt16(); n > 0; n--)
            {
                var d = new MeshDef { Comp = Str(), Part = Str(), Color = new Color32(r.ReadByte(), r.ReadByte(), r.ReadByte(), 255) };
                d.Smooth = 1 - r.ReadByte() / 255f;
                d.Metal = r.ReadByte() / 255f * 0.35f;   // toned down: there is no surrounding scene to reflect
                d.TwoSided = r.ReadByte() == 1;
                var pos = new Vector3[r.ReadUInt32()];
                var nor = new Vector3[pos.Length];
                for (int i = 0; i < pos.Length; i++) { pos[i] = Millimetres(); nor[i] = new Vector3(r.ReadSByte(), r.ReadSByte(), r.ReadSByte()) / 127f; }
                var index = new int[r.ReadUInt32()];
                for (int i = 0; i < index.Length; i++) index[i] = (int)r.ReadUInt32();
                var lines = new Vector3[r.ReadUInt32()];
                for (int i = 0; i < lines.Length; i++) lines[i] = Millimetres();
                d.Mesh = new Mesh { name = d.Part, vertices = pos, normals = nor, triangles = index };
                if (lines.Length > 0) d.Lines = LineMesh(lines);
                m.Meshes.Add(d);
            }
            return m;
        }

        private static Mesh LineMesh(Vector3[] points)
        {
            var mesh = new Mesh { indexFormat = points.Length > 65000 ? IndexFormat.UInt32 : IndexFormat.UInt16, vertices = points };
            mesh.SetIndices(Enumerable.Range(0, points.Length).ToArray(), MeshTopology.Lines, 0);
            return mesh;
        }

        // ---------- materials ----------
        public static readonly Color InkColor = new Color32(0x1E, 0x21, 0x17, 150), Signal = new Color32(0xE8, 0x57, 0x1B, 255);
        private static Material _ink, _hotInk, _ghostInk;

        public static Material Ink(Color c) => new Material(Resources.Load<Shader>("Shaders/Ink")) { color = c };
        public static Material Paint(Color c, float smooth = 0.2f, float metal = 0, bool twoSided = false)
        {
            var m = new Material(Resources.Load<Shader>("Shaders/Paint")) { color = c };
            m.SetFloat("_Smooth", smooth); m.SetFloat("_Metal", metal); m.SetFloat("_Cull", twoSided ? 0 : 2);
            return m;
        }

        // ---------- instance ----------
        public sealed class Piece : MonoBehaviour
        {
            public string Comp, Part;
            internal Color Base;
            internal Renderer Body, Edges;
            internal Vector3 Moved, MoveTarget;   // offset from being removed
            internal bool Hot, Ghost;
        }

        private Model _model;
        private readonly List<Piece> _pieces = new List<Piece>();
        private float _explode;
        private bool _still;
        public bool Exploded { get; set; }
        /// <summary>True when no part is still moving.</summary>
        public bool Settled { get; private set; }
        public string Type { get; private set; }

        public static VehicleView Create(string type, Transform parent)
        {
            var v = new GameObject(type).AddComponent<VehicleView>();
            v.transform.SetParent(parent, false);
            v.Type = type;
            v._model = Load(type);
            _ink = _ink ? _ink : Ink(InkColor);
            _hotInk = _hotInk ? _hotInk : Ink(Signal);
            _ghostInk = _ghostInk ? _ghostInk : Ink(new Color(0.12f, 0.13f, 0.09f, 0.13f));
            foreach (var d in v._model.Meshes)
            {
                var p = new GameObject(d.Part).AddComponent<Piece>();
                p.transform.SetParent(v.transform, false);
                p.Comp = d.Comp; p.Part = d.Part; p.Base = d.Color;
                p.Body = AddMesh(p.gameObject, d.Mesh, Paint(d.Color, d.Smooth, d.Metal, d.TwoSided));
                if (d.Lines != null)
                {
                    var e = new GameObject("edges");
                    e.transform.SetParent(p.transform, false);
                    p.Edges = AddMesh(e, d.Lines, _ink);
                    p.Edges.shadowCastingMode = ShadowCastingMode.Off;
                }
                p.gameObject.AddComponent<MeshCollider>().sharedMesh = d.Mesh;
                v._pieces.Add(p);
            }
            return v;
        }

        /// <summary>A light one-mesh version of the vehicle for the fleet yard.</summary>
        public static GameObject CreateSimple(string type, Transform parent)
        {
            var m = Load(type);
            if (m.Merged == null)
            {
                var outer = m.Meshes.Where(d => d.Comp == "hull" || d.Comp == "running").ToArray();
                m.Merged = new Mesh { indexFormat = IndexFormat.UInt32 };
                var tinted = outer.Select(d => new CombineInstance { mesh = Tinted(d), transform = Matrix4x4.identity }).ToArray();
                m.Merged.CombineMeshes(tinted);
                foreach (var t in tinted) Destroy(t.mesh);
                m.MergedLines = LineMesh(outer.Where(d => d.Lines != null).SelectMany(d => d.Lines.vertices).ToArray());
            }
            var go = new GameObject(type);
            go.transform.SetParent(parent, false);
            AddMesh(go, m.Merged, Paint(Color.white, twoSided: true));
            var e = new GameObject("edges");
            e.transform.SetParent(go.transform, false);
            AddMesh(e, m.MergedLines, _ink = _ink ? _ink : Ink(InkColor)).shadowCastingMode = ShadowCastingMode.Off;
            var box = go.AddComponent<BoxCollider>();
            box.center = m.Merged.bounds.center; box.size = m.Merged.bounds.size;
            return go;
        }

        private static Mesh Tinted(MeshDef d)
        {
            var c = QualitySettings.activeColorSpace == ColorSpace.Linear ? d.Color.linear : d.Color;   // vertex colours are not converted by Unity
            var mesh = Instantiate(d.Mesh);
            mesh.colors = Enumerable.Repeat(c, mesh.vertexCount).ToArray();
            return mesh;
        }

        public static Renderer AddMesh(GameObject go, Mesh mesh, Material mat)
        {
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var r = go.AddComponent<MeshRenderer>();
            r.sharedMaterial = mat;
            return r;
        }

        private void OnDestroy() { foreach (var p in _pieces) if (p) Destroy(p.Body.sharedMaterial); }

        // ---------- looks ----------
        /// <summary>Colours each component by its health (0 to 1).</summary>
        public void SetHeat(System.Func<string, float> health)
        {
            foreach (var p in _pieces)
            {
                if (p.Comp == "hull") continue;
                p.Body.sharedMaterial.color = health == null ? p.Base : Color.Lerp(p.Base, HealthColor(health(p.Comp)), 0.82f);
            }
        }

        public static Color HealthColor(float h) =>
            h >= 0.75f ? new Color32(0x4F, 0x8A, 0x3C, 255) : h >= 0.45f ? new Color32(0xD9, 0x9A, 0x1E, 255) : new Color32(0xC0, 0x39, 0x2B, 255);

        /// <summary>Reduces components to faint outlines that cannot be picked: the hull, and optionally the running gear.</summary>
        public void SetGhost(bool hull, bool running = false)
        {
            foreach (var p in _pieces)
            {
                bool ghost = p.Ghost = p.Comp == "hull" ? hull : p.Comp == "running" && running;
                p.Body.enabled = !ghost;
                p.GetComponent<Collider>().enabled = !ghost;
                if (p.Edges) p.Edges.sharedMaterial = p.Hot ? _hotInk : ghost ? _ghostInk : _ink;
            }
        }

        /// <summary>Makes a part or a whole component pulse orange; null clears it.</summary>
        public void Highlight(string id)
        {
            foreach (var p in _pieces)
            {
                bool on = id != null && (p.Part == id || p.Comp == id);
                if (on == p.Hot) continue;
                p.Hot = on;
                if (p.Edges) p.Edges.sharedMaterial = on ? _hotInk : p.Ghost ? _ghostInk : _ink;
                if (!on) p.Body.sharedMaterial.SetColor("_Glow", Color.clear);
            }
        }

        // ---------- geometry ----------
        /// <summary>Lifts a part away (out) or puts it back. `dir` is in the power pack's axes, as written in the procedures.</summary>
        public void MovePart(string part, Vector3 dir, float dist, bool away)
        {
            var offset = away ? _model.PowerPack.MultiplyVector(new Vector3(dir.x, dir.y, -dir.z).normalized * dist) : Vector3.zero;
            foreach (var p in _pieces) if (p.Part == part) p.MoveTarget = offset;
        }

        /// <summary>No part is taken off.</summary>
        public bool Whole => _pieces.TrueForAll(p => p.MoveTarget == Vector3.zero);
        public void ResetParts() { foreach (var p in _pieces) p.MoveTarget = Vector3.zero; }

        /// <summary>As newly built, for the next page that shows it.</summary>
        public void Clean()
        {
            Highlight(null); SetGhost(false); SetHeat(null); ResetParts(); Exploded = false;
            foreach (var p in _pieces) p.Moved = Vector3.zero;
            _explode = 0; _still = false;
        }

        /// <summary>World-space box around a part or component; falls back to the whole vehicle.</summary>
        public Bounds BoundsOf(string id)
        {
            Bounds? all = null;
            foreach (var p in _pieces)
                if (id == null || p.Part == id || p.Comp == id)
                {
                    if (all is Bounds b) { b.Encapsulate(p.Body.bounds); all = b; } else all = p.Body.bounds;
                }
            return all ?? BoundsOf(null);
        }

        private void Update()
        {
            float dt = Time.deltaTime;
            float pulse = 0.35f + 0.35f * Mathf.Sin(Time.time * 5);
            foreach (var p in _pieces) if (p.Hot) p.Body.sharedMaterial.SetColor("_Glow", new Color(0.91f, 0.34f, 0.1f) * pulse);
            // nothing to move: the parts stay where they are
            float open = Exploded ? 1 : 0; bool moving = Mathf.Abs(_explode - open) > 1e-4f;
            if (!moving) foreach (var p in _pieces) if ((p.Moved - p.MoveTarget).sqrMagnitude > 1e-8f) { moving = true; break; }
            if (!moving && _still) return;
            _still = !moving;
            _explode = Mathf.Lerp(_explode, Exploded ? 1 : 0, Mathf.Min(1, dt * 4));
            Settled = Mathf.Abs(_explode - (Exploded ? 1 : 0)) < 0.01f;
            foreach (var p in _pieces)
            {
                p.Moved = Vector3.Lerp(p.Moved, p.MoveTarget, Mathf.Min(1, dt * 5));
                if ((p.Moved - p.MoveTarget).sqrMagnitude > 1e-4f) Settled = false;
                _model.Explode.TryGetValue(p.Comp, out var away);
                p.transform.localPosition = p.Moved + away * _explode;
            }
        }
    }
}
