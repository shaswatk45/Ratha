using System.Collections.Generic;
using System.Linq;
using UnityEngine;
using UnityEngine.UIElements;

namespace Ratha
{
    /// <summary>The motor pool: all twelve vehicles in 3D with live status, the fleet table and the alert log.</summary>
    public sealed class FleetPage : Page
    {
        private sealed class Slot { public GameObject Body; public Material Disc; public VisualElement Tag; public Vector3 Top; }

        private readonly Dictionary<string, Slot> _slots = new Dictionary<string, Slot>();
        private readonly VisualElement _kpis = Ui.Box("kpis"), _table, _alerts, _speeds = Ui.Box("");

        public FleetPage(App app) : base(app, "Fleet", "Fig 1 · Motor pool, live status")
        {
            Scenery.Ground(World, 30, 62);
            Panel.Add(_kpis);
            _table = Ui.Plate(Panel, "Vehicles", "click to inspect");
            _alerts = Ui.Plate(Panel, "Alert log", "newest first");
            Overlay.Add(Ui.Box("toolbar", _speeds));
        }

        protected override void Enter()
        {
            App.Rig.Orbit(new Vector3(0.6f, 0, 0), 55, 150, 28, jump: true);
            ShowFleet(); ShowAlerts();
        }

        /// <summary>Parks the vehicles in rows by type.</summary>
        private void Park(IReadOnlyList<Node> vehicles)
        {
            float z = -9;
            foreach (var row in vehicles.GroupBy(v => v["type"].Str))
            {
                int n = row.Count(), i = 0;
                foreach (var v in row)
                {
                    var spot = new GameObject(v["id"].Str).transform;
                    spot.SetParent(World, false);
                    spot.localPosition = new Vector3((i++ - (n - 1) / 2f) * 6.2f, 0, z);
                    spot.localRotation = Quaternion.Euler(0, -90, 0);
                    var slot = _slots[v["id"].Str] = new Slot { Body = VehicleView.CreateSimple(row.Key, spot), Disc = VehicleView.Ink(Color.clear) };
                    var disc = Scenery.Disc(spot, 4.4f, slot.Disc);
                    disc.localPosition = new Vector3(0, 0.02f, 0);
                    slot.Top = spot.position + Vector3.up * 3.6f;
                    var id = v["id"].Str;
                    slot.Tag = Ui.Btn("", "tag", () => Inspect(id));
                    slot.Tag.Add(Ui.Box("dot")); slot.Tag.Add(Ui.Text(v["name"].Str, "tag-text"));
                    Overlay.Add(slot.Tag);
                }
                z += 10;
            }
        }

        /// <summary>Moves the camera to one vehicle in the yard.</summary>
        public void LookAt(string id) { if (_slots.TryGetValue(id, out var s)) App.Rig.Orbit(s.Top + Vector3.down * 2, 24, 150, 22); }

        private void Inspect(string id) { App.VehicleId = id; App.Go("twin"); }

        public override void FleetChanged() => Refresh("fleet", ShowFleet);

        private void ShowFleet()
        {
            var f = Backend.Fleet;
            var vehicles = f["vehicles"].Items;
            if (vehicles.Count == 0) return;
            if (_slots.Count == 0) Park(vehicles);

            foreach (var v in vehicles)
            {
                var s = _slots[v["id"].Str];
                var c = Ui.StatusColor(v["status"].Str);
                s.Disc.color = new Color(c.r, c.g, c.b, v["status"].Str == "FMC" ? 0.16f : 0.42f);
                s.Tag[0].style.backgroundColor = c;
            }

            _kpis.Clear();
            _kpis.Add(Ui.Kpi("Readiness", Ui.Pct(f["readiness"].Num), "FMC + half of PMC"));
            foreach (var s in new[] { "FMC", "PMC", "NMC" })
                _kpis.Add(Ui.Kpi(s, f["counts"][s].Num.ToString("0"), Ui.StatusText(s).ToLowerInvariant(), Ui.StatusColor(s)));

            _table.Clear();
            foreach (var v in vehicles.OrderBy(v => v["hi"].Num))
            {
                var id = v["id"].Str;
                var row = Ui.Btn("", "row", () => Inspect(id));
                row.Add(Ui.Status(v["status"].Str));
                row.Add(Ui.Box("grow", Ui.Text(v["name"].Str, "row-title"),
                    Ui.Text(v["faulty"].Bool ? Kb.Fault(v["top"].Str)["name"].Str : "No fault detected", "row-note")));
                row.Add(Ui.Box("right", Ui.Text(Ui.Pct(v["hi"].Num), "mono strong"),
                    Ui.Text(v["rul"].IsNull ? "" : $"RUL {v["rul"]["mean"].Num:0} h", "mono dim")));
                _table.Add(row);
            }

            _speeds.Clear();
            var speeds = new (string, double)[] { ("Pause", 0), ("Demo", 0.02), ("1×", 1), ("4×", 4), ("16×", 16) };
            _speeds.Add(Ui.Choice(speeds.Select(s => (s.Item1, System.Math.Abs(f["speed"].Num - s.Item2) < 1e-6, (System.Action)(() => SetSpeed(s.Item2))))));
        }

        private void SetSpeed(double speed) => Run(async () => { await Backend.Post("/api/sim", Node.Obj("speed", speed)); await Backend.Refresh(); });

        public override void AlertsChanged() => Refresh("alerts", ShowAlerts);

        private void ShowAlerts()
        {
            _alerts.Clear();
            foreach (var a in Backend.Alerts.Take(12))
            {
                var level = a["level"].Str;
                var e = Ui.Box("alert", Ui.Text($"{a["name"].Str}   +{a["simHours"].Num:0.0} h", "mono dim"), Ui.Text(a["text"].Str, "wrap"));
                e.style.borderLeftColor = level == "info" ? Ui.Rule : level == "caution" ? Ui.Amber : Ui.Red;
                _alerts.Add(e);
            }
            if (_alerts.childCount == 0) _alerts.Add(Ui.Text("No alerts yet.", "dim"));
        }

        public override void Tick()
        {
            foreach (var s in _slots.Values)
            {
                var p = App.Rig.ToStage(s.Top);
                s.Tag.visible = p != null;
                if (p is Vector2 at) s.Tag.style.translate = new Translate(at.x, at.y);
            }
        }

        public override void Clicked(Ray ray)
        {
            if (Physics.Raycast(ray, out var hit, 200))
                foreach (var s in _slots) if (hit.collider.gameObject == s.Value.Body) { Inspect(s.Key); return; }
        }
    }

    /// <summary>Simple shapes used to dress the 3D scenes.</summary>
    public static class Scenery
    {
        private static readonly Dictionary<Color, Material> Paints = new Dictionary<Color, Material>();
        private static Material Paint(Color c) => Paints.TryGetValue(c, out var m) && m ? m : Paints[c] = VehicleView.Paint(c, 0.1f);
        /// <summary>Works while playing and in the editor's preview.</summary>
        public static void Discard(Object o) { if (Application.isPlaying) Object.Destroy(o); else Object.DestroyImmediate(o); }

        public static Renderer Ground(Transform parent, float fadeStart, float fadeEnd)
        {
            var go = GameObject.CreatePrimitive(PrimitiveType.Quad);
            Discard(go.GetComponent<Collider>());
            go.name = "Ground";
            go.transform.SetParent(parent, false);
            go.transform.localRotation = Quaternion.Euler(90, 0, 0);
            go.transform.localScale = Vector3.one * fadeEnd * 2.4f;
            var m = new Material(Resources.Load<Shader>("Shaders/Ground"));
            m.SetColor("_Color", new Color32(0xF0, 0xE9, 0xD8, 255));
            m.SetColor("_Line", new Color(0.42f, 0.38f, 0.22f, 0.55f));
            m.SetColor("_Shade", new Color(0.12f, 0.13f, 0.09f, 0.45f));
            m.SetColor("_Fade", App.Paper);
            m.SetFloat("_FadeStart", fadeStart); m.SetFloat("_FadeEnd", fadeEnd);
            var r = go.GetComponent<Renderer>();
            r.sharedMaterial = m;
            return r;
        }

        /// <summary>A flat circle on the ground.</summary>
        public static Transform Disc(Transform parent, float radius, Material mat)
        {
            const int n = 48;
            var v = new Vector3[n + 1];
            var t = new int[n * 3];
            for (int i = 0; i < n; i++)
            {
                float a = i * Mathf.PI * 2 / n;
                v[i + 1] = new Vector3(Mathf.Cos(a), 0, Mathf.Sin(a)) * radius;
                t[i * 3] = 0; t[i * 3 + 1] = (i + 1) % n + 1; t[i * 3 + 2] = i + 1;
            }
            var go = new GameObject("Disc");
            go.transform.SetParent(parent, false);
            VehicleView.AddMesh(go, new Mesh { vertices = v, triangles = t }, mat).shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            return go.transform;
        }

        public static Transform Block(Transform parent, Vector3 center, Vector3 size, Color color, PrimitiveType shape = PrimitiveType.Cube)
        {
            var go = GameObject.CreatePrimitive(shape);
            Discard(go.GetComponent<Collider>());
            go.transform.SetParent(parent, false);
            go.transform.localPosition = center;
            go.transform.localScale = size;
            go.GetComponent<Renderer>().sharedMaterial = Paint(color);
            return go.transform;
        }
    }
}
