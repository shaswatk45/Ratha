using System.Collections.Generic;
using System.Linq;
using UnityEngine;
using UnityEngine.UIElements;

namespace Ratha
{
    /// <summary>
    /// Guided fault finding. The backend's Bayesian engine combines the crew's words, answered questions,
    /// test results and the AI classifier, and picks the most informative next test.
    /// </summary>
    public sealed class DiagnosePage : VehiclePage
    {
        private const double Sure = 0.9;

        private readonly Dictionary<string, bool> _evidence = new Dictionary<string, bool>();
        private readonly TextField _complaint = new TextField { multiline = true, value = "" };
        private readonly VisualElement _head = Ui.Box(""), _results = Ui.Box("");
        private string _vehicle;
        private int _asked; private bool _failed;

        public DiagnosePage(App app) : base(app, "Diagnose", "Fig 3 · Suspect component")
        {
            Panel.Add(_head);
            var words = Ui.Plate(Panel, "Crew complaint", "plain words");
            _complaint.AddToClassList("field");
            words.Add(_complaint);
            words.Add(Ui.Box("line", Ui.Btn("Analyse", "primary", Load), Ui.Btn("Start over", "", Restart)));
            Panel.Add(_results);
        }

        protected override void Enter()
        {
            App.Rig.Orbit(new Vector3(0, 1.2f, 0), 17, 215, 22, jump: true);
            ShowVehicle();
            if (_vehicle != App.VehicleId) Restart(); else Load();
        }

        private void Restart()
        {
            _vehicle = App.VehicleId;
            _evidence.Clear();
            _complaint.value = "";
            _results.Clear();
            ShowVehicle();
            Load();
        }

        protected override void ViewCreated() { View.SetGhost(true); View.Exploded = true; }

        public override void FleetChanged() { if (!View) Restart(); else if (_failed) Load(); }   // the backend is back

        /// <summary>True once the ranked faults are on screen.</summary>
        public bool Answered => _results.childCount > 1;

        public void Ask(string complaint) { _complaint.value = complaint; Load(); }

        private void Answer(string id, bool yes) { _evidence[id] = yes; Load(); }

        private void Load() => Run(async () =>
        {
            var id = App.VehicleId; int mine = ++_asked; _failed = false;
            if (_results.childCount == 0) _results.Add(Ui.Text("Analysing…", "dim"));
            var evidence = "{" + string.Join(",", _evidence.Select(e => $"\"{e.Key}\":{(e.Value ? "true" : "false")}")) + "}";
            Node d = null;
            try { d = await Backend.Post("/api/diagnose", Node.Obj("vehicle", id, "complaint", _complaint.value, "evidence", new Node.Raw(evidence))); }
            finally { if (mine == _asked) _failed = d == null; }
            if (IsOpen && mine == _asked && id == App.VehicleId) Render(d);   // only the newest answer counts
        });

        private void Render(Node d)
        {
            _head.Clear();
            _head.Add(Selector(Restart));
            _results.Clear();

            var symptoms = d["symptoms"].Items;
            if (symptoms.Count > 0)
            {
                var found = Ui.Plate(_results, "Understood", $"{symptoms.Count} symptoms");
                found.Add(Ui.Box("chips", symptoms.Select(s => (VisualElement)Ui.Text((s["present"].Bool ? "+ " : "not: ") + Label(s["id"].Str), s["present"].Bool ? "chip" : "chip off")).ToArray()));
            }

            var top = d["ranked"][0];
            var fault = Kb.Fault(top["id"].Str);
            var ranking = Ui.Plate(_results, "Likely faults", "all evidence combined");
            foreach (var r in d["ranked"].Items.Take(4))
                ranking.Add(Ui.Bar(Kb.Fault(r["id"].Str)["name"].Str, r["p"].Num, Ui.Pct(r["p"].Num), Ui.Signal));

            if (top["p"].Num >= Sure)
            {
                var done = Ui.Plate(_results, "Diagnosis", Ui.Pct(top["p"].Num) + " sure");
                done.Add(Ui.Text(fault["name"].Str, "h2"));
                done.Add(Ui.Text(fault["blurb"].Str, "wrap dim"));
                done.Add(Ui.Box("line", Ui.Btn("Raise work order", "", () => Order(fault)), Ui.Btn("Repair in bay", "primary", () => App.Go("bay"))));
            }

            var question = d["question"];
            if (!question.IsNull)
            {
                var ask = Ui.Plate(_results, "Ask the crew", "most useful question");
                ask.Add(Ui.Text(question["label"].Str + "?", "strong wrap"));
                ask.Add(YesNo(question["id"].Str, "Yes", "No"));
            }

            var tests = Ui.Plate(_results, "Next best tests", "information per minute");
            foreach (var t in d["tests"].Items.Take(3))
            {
                var test = t["test"];
                tests.Add(Ui.Box("test", Ui.Text(test["name"].Str, "strong"), Ui.Text($"{test["mins"].Num:0} min · {t["gain"].Num:0.00} bits · {test["tool"].Str}", "mono dim wrap"),
                    YesNo(test["id"].Str, test["pos"].Str, test["neg"].Str)));
            }

            // the more likely a component is to be at fault, the redder it is drawn
            if (!View) return;
            var suspicion = d["ranked"].Items.ToDictionary(r => Kb.Fault(r["id"].Str)["comp"].Str, r => r["p"].F);
            View.SetHeat(c => suspicion.TryGetValue(c, out var p) ? 1 - p : 1);
            View.Highlight(fault["comp"].Str);
        }

        private static string Label(string id) => Kb.Root["symptoms"].Items.First(s => s["id"].Str == id)["label"].Str;

        private VisualElement YesNo(string id, string yes, string no) =>
            Ui.Box("line", Ui.Btn(yes, "small", () => Answer(id, true)), Ui.Btn(no, "small", () => Answer(id, false)));

        private void Order(Node fault) => Run(async () =>
        {
            var wo = await Backend.Post("/api/workorders", Node.Obj("vehicle", App.VehicleId, "name", App.Vehicle["name"].Str, "fault", fault["id"].Str,
                "proc", fault["proc"].Str, "priority", "routine", "source", "Unity diagnosis"));
            App.Toast($"Work order {wo["id"].Str} raised for {App.Vehicle["name"].Str}");
        });

        public override void Tick() =>
            App.Tip(App.Hovered() is VehicleView.Piece p ? Kb.PartName(p.Part) : null);
    }
}
