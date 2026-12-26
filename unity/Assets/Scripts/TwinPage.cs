using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;
using UnityEngine.UIElements;

namespace Ratha
{
    /// <summary>Pages that show one vehicle in the middle of the 3D view.</summary>
    public abstract class VehiclePage : Page
    {
        private static readonly Dictionary<string, VehicleView> Models = new Dictionary<string, VehicleView>();
        protected VehicleView View { get; private set; }

        protected VehiclePage(App app, string title, string figure) : base(app, title, figure) => Scenery.Ground(World, 14, 34);

        /// <summary>Builds the 3D model for the selected vehicle if it is not already shown.</summary>
        protected void ShowVehicle()
        {
            var type = App.Vehicle?["type"].Str;
            if (type == null || (View && View.Type == type && View.transform.parent == World)) return;
            // the three pages share one model of each type: whoever is open has it
            foreach (var other in Models.Values) if (other && other.transform.parent == World) other.gameObject.SetActive(false);
            if (Models.TryGetValue(type, out var view) && view) { view.transform.SetParent(World, false); view.gameObject.SetActive(true); view.Clean(); }
            else view = Models[type] = VehicleView.Create(type, World);
            View = view;
            ViewCreated();
        }

        protected virtual void ViewCreated() { }

        /// <summary>Previous / name / next header used to choose the vehicle.</summary>
        protected VisualElement Selector(Action changed)
        {
            void Move(int by)
            {
                var ids = Backend.Fleet["vehicles"].Items.Select(v => v["id"].Str).ToList();
                if (ids.Count == 0) return;
                App.VehicleId = ids[(ids.IndexOf(App.VehicleId) + by + ids.Count) % ids.Count];
                changed();
            }
            var v = App.Vehicle;
            return Ui.Box("selector", Ui.Btn("<", "small", () => Move(-1)),
                Ui.Box("grow center", Ui.Text(v?["name"].Str ?? "", "h2"), Ui.Text(v == null ? "" : $"{v["hull"].Str} · {v["hours"].Num:0} engine-h · {v["climate"].Str}", "mono dim")),
                Ui.Btn(">", "small", () => Move(1)));
        }
    }

    /// <summary>Digital twin of one vehicle: component health in 3D and the AI assessment beside it.</summary>
    public sealed class TwinPage : VehiclePage
    {
        private readonly Dictionary<string, bool> _on = new Dictionary<string, bool> { ["heat"] = true, ["xray"] = false, ["explode"] = false, ["callouts"] = true };
        private readonly VisualElement _toolbar = Ui.Box("toolbar"), _content = Ui.Box(""), _head = Ui.Box(""), _tabBar = Ui.Box("tabs");
        private int _tab;
        private readonly TrendChart _rul = new TrendChart(300, " h", Ui.Signal);
        private readonly Dictionary<string, VisualElement> _callouts = new Dictionary<string, VisualElement>();
        private Node _detail;
        private double _shownAt = -1;
        private string _selected;   // component picked in the 3D view
        private Node _imagined;     // assessment of a "what if", shown on the model instead of the real one
        public TwinTools Tools { get; }

        public TwinPage(App app) : base(app, "Digital twin", "Fig 2 · Component health")
        {
            Tools = new TwinTools(app, Run, a => { _imagined = a; Apply(); });
            foreach (var e in new[] { _head, _tabBar, _content, Tools.Sensors, Tools.Talk }) Panel.Add(e);
            ShowTab(0);
            Overlay.Add(_toolbar);
            int n = 0;
            foreach (var c in Kb.Root["components"].Items)
            {
                var id = c["id"].Str;
                var b = Ui.Btn((++n).ToString(), "callout", () => Select(id));
                _callouts[id] = b;
                Overlay.Add(b);
            }
        }

        protected override void Enter()
        {
            App.Rig.Orbit(new Vector3(0, 1.2f, 0), 17, 215, 22, jump: true);
            Changed();
            Tools.Listen(true);
        }

        protected override void Leave() => Tools.Listen(false);

        private void Changed() { _detail = null; _selected = null; _content.Clear(); _content.Add(Ui.Text("Reading the vehicle's sensors…", "dim")); ShowVehicle(); Tools.Reset(); Load(); }

        /// <summary>0 = AI assessment, 1 = sensors and what-if, 2 = ask and phone.</summary>
        public void ShowTab(int tab)
        {
            _tab = tab;
            _tabBar.Clear();
            var names = new[] { "AI assessment", "Sensors", "Ask + phone" };
            _tabBar.Add(Ui.Choice(names.Select((n, i) => (n, i == _tab, (Action)(() => ShowTab(i))))));
            var pages = new[] { _content, Tools.Sensors, Tools.Talk };
            for (int i = 0; i < pages.Length; i++) pages[i].style.display = i == tab ? DisplayStyle.Flex : DisplayStyle.None;
        }

        /// <summary>Opens the hull and points out one component, for the presenter.</summary>
        public void Show(string comp)
        {
            _on["xray"] = true;
            _selected = comp;
            ShowTab(0);
            Apply();
        }

        protected override void ViewCreated() => Apply();

        public override void FleetChanged()
        {
            if (!View) { Changed(); return; }
            // the detail call is heavier than the feed, so ask only when there is something new
            if (Backend.Fleet["simHours"].Num != _shownAt) Load();
        }

        private void Load() => Run(async () =>
        {
            var id = App.VehicleId;
            _shownAt = Backend.Fleet["simHours"].Num;
            var d = await Backend.Get($"/api/vehicles/{id}?n=240");
            if (id != App.VehicleId || !IsOpen) return;   // the user moved on while this was loading
            _detail = d;
            Refresh("detail", () => { Apply(); Render(); Tools.SetDetail(d); });
        });

        // ---------- 3D ----------
        public void Toggle(string what) { _on[what] = !_on[what]; Apply(); }

        private void Apply()
        {
            _toolbar.Clear();
            _toolbar.Add(Ui.Box("choice", new[] { ("Heat", "heat"), ("X-ray", "xray"), ("Explode", "explode"), ("Callouts", "callouts") }
                .Select(t => (VisualElement)Ui.Btn(t.Item1, _on[t.Item2] ? "small on" : "small", () => Toggle(t.Item2))).ToArray()));
            if (!View || !IsOpen) return;
            View.SetHeat(_on["heat"] && _detail != null ? Health : (Func<string, float>)null);
            View.SetGhost(_on["xray"]);
            View.Exploded = _on["explode"];
            View.Highlight(_selected);
        }

        private float Health(string comp)
        {
            var h = (_imagined ?? _detail)["health"][comp];
            return h.IsNull ? 1 : h.F;
        }

        private void Select(string comp) { ShowTab(0); _selected = _selected == comp ? null : comp; Apply(); if (_detail != null) Render(); }

        public override void Tick()
        {
            App.Tip(App.Hovered() is VehicleView.Piece p && p.Comp != "hull" ? Kb.PartName(p.Part) : null);
            Sound.Engine(App.Vehicle?["last"]["rpm"].F);
            foreach (var c in _callouts)
            {
                var (id, e) = (c.Key, c.Value);
                var at = View && _on["callouts"] ? App.Rig.ToStage(View.BoundsOf(id).center) : null;
                e.visible = at != null;
                if (at is Vector2 a) e.style.translate = new Translate(a.x - 12, a.y - 12);
                e.style.backgroundColor = _detail == null ? Color.white : id == _selected ? Ui.Signal : Health(id) < 0.75f ? VehicleView.HealthColor(Health(id)) : new Color(0.96f, 0.95f, 0.89f);
                e.style.color = id == _selected || (_detail != null && Health(id) < 0.75f) ? Color.white : Ui.Ink;
            }
        }

        public override void Clicked(Ray ray)
        {
            if (App.Pick(ray) is VehicleView.Piece p && p.Comp != "hull") Select(p.Comp);
        }

        // ---------- panel ----------
        private void Render()
        {
            var d = _detail; var a = d["assessment"]; var rul = d["rul"];
            _content.Clear();
            _head.Clear();
            _head.Add(Selector(Changed));

            var state = Ui.Plate(_content, "AI assessment", $"{d["type"].Str} · {a["top"].Str}");
            state.Add(Ui.Box("line", Ui.Status(d["status"].Str), Ui.Text(Ui.StatusText(d["status"].Str), "strong")));
            state.Add(Ui.Box("kpis",
                Ui.Kpi("Health", Ui.Pct(d["hi"].Num), "weakest component", VehicleView.HealthColor(d["hi"].F)),
                Ui.Kpi("Anomaly", d["anomaly"]["score"].Num.ToString("0.0") + "×", d["anomaly"]["alarm"].Bool ? "above threshold" : "normal"),
                Ui.Kpi("Useful life", rul.IsNull ? "300+ h" : $"{rul["mean"].Num:0} h", rul.IsNull ? "no fault developing" : $"90%: {rul["lo"].Num:0}–{rul["hi"].Num:0} h")));

            if (_selected != null)
            {
                var c = Kb.Component(_selected);
                var body = Ui.Plate(_content, c["name"].Str, c["code"].Str);
                body.Add(Ui.Bar("Health", Health(_selected), Ui.Pct(Health(_selected)), VehicleView.HealthColor(Health(_selected))));
                body.Add(Ui.Text(c["desc"].Str, "wrap dim"));
            }

            var probs = Ui.Plate(_content, "Fault probability", "neural classifier");
            foreach (var p in d["probs"].Fields.OrderByDescending(p => p.Value.Num).Take(4))
                probs.Add(Ui.Bar(Kb.Fault(p.Key)["name"].Str, p.Value.Num, Ui.Pct(p.Value.Num), p.Key == "NOM" ? Ui.Ok : Ui.Signal));

            if (d["faulty"].Bool)
            {
                var why = Ui.Plate(_content, "Why", "sensors behind the prediction");
                var top = a["explain"].Fields.OrderByDescending(e => e.Value["total"].Num).Take(4).ToList();
                double max = Math.Max(1e-6, top[0].Value["total"].Num);
                foreach (var e in top)
                    why.Add(Ui.Bar(Kb.Sensor(e.Key)["name"].Str, e.Value["total"].Num / max, $"{a["meanZ"][e.Key].Num:+0.0;-0.0} sd", Ui.Ink));

                var trend = Ui.Plate(_content, "Remaining useful life", "last 120 h, 90% band");
                _rul.Set(d["hiHistory"].Items.Select(h => (h["rul"].IsNull ? (float?)null : h["rul"].F, h["lo"].F, h["up"].F)));
                trend.Add(_rul);
            }

            _content.Add(Ui.Box("line", Ui.Btn("Diagnose", "", () => App.Go("diagnose")), Ui.Btn("Repair in bay", "primary", () => App.Go("bay"))));

            var inject = Ui.Plate(_content, "Instructor", "plant a fault");
            inject.Add(Ui.Box("chips", Kb.Root["faults"].Items.Skip(1).Select(f => (VisualElement)Ui.Btn(f["id"].Str, "small", () => Command("inject", Node.Obj("fault", f["id"].Str, "d", 0.6)))).ToArray()));
            inject.Add(Ui.Btn("Clear all faults", "small", () => Command("repair", "{}")));
        }

        private void Command(string action, string json) => Run(async () =>
        {
            await Backend.Post($"/api/vehicles/{App.VehicleId}/{action}", json);
            await Backend.Refresh();
            Load();
        });
    }
}
