using System.Collections.Generic;
using System.Linq;
using UnityEngine;
using UnityEngine.UIElements;

namespace Ratha
{
    /// <summary>
    /// First-person maintenance bay. The trainee walks around the vehicle and carries out a procedure by
    /// selecting the right part at each step. Guided mode shows the part; assess mode scores the trainee.
    /// Headset mode draws both eyes and selects by looking at a part.
    /// </summary>
    public sealed class BayPage : VehiclePage
    {
        private const float GazeTime = 1.4f;
        private static readonly Rect Room = new Rect(-7.5f, -5.5f, 15, 11);

        private Node _proc;
        private bool _assess;
        private int _step, _errors, _firstTry;
        private bool _missed;          // the current step already had a wrong pick
        private float _started;
        private string _goTo;         // part to walk to as soon as nothing is moving
        private bool? _enclosed;      // whether the step's part is hidden from everywhere; null until needed
        private readonly VisualElement _toolbar = Ui.Box("toolbar"), _content = Ui.Box("");
        private VisualElement _board;  // drawn on the wall screen
        private UIDocument _screen;    // switched off while the bay is closed
        private Transform _reticle, _pointer;
        private VehicleView.Piece _gazed;
        private float _gazeStart;

        public int StepIndex => _step;
        public int Errors => _errors;
        public bool Active => _proc != null && _step < Steps.Count;
        private IReadOnlyList<Node> Steps => _proc["steps"].Items;
        private Node Step => Steps[_step];

        public BayPage(App app) : base(app, "Maintenance bay", "Fig 4 · Drag to look, W A S D to walk")
        {
            BuildRoom();
            Panel.Add(_content);
            Overlay.Add(_toolbar);
        }

        // ---------- room ----------
        private void BuildRoom()
        {
            Color wall = new Color32(0xC9, 0xC2, 0xA6, 255), olive = new Color32(0x4D, 0x5A, 0x2B, 255), dark = new Color32(0x2B, 0x33, 0x19, 255), steel = new Color32(0x6B, 0x70, 0x68, 255);
            float w = Room.width / 2 + 1, d = Room.height / 2 + 1;
            foreach (var s in new[] { -1, 1 })
            {
                Scenery.Block(World, new Vector3(0, 2.5f, s * d), new Vector3(w * 2, 5, 0.2f), wall);
                Scenery.Block(World, new Vector3(0, 0.6f, s * (d - 0.12f)), new Vector3(w * 2, 1.2f, 0.06f), olive);
                Scenery.Block(World, new Vector3(s * w, 2.5f, 0), new Vector3(0.2f, 5, d * 2), wall);
                Scenery.Block(World, new Vector3(s * (w - 0.12f), 0.6f, 0), new Vector3(0.06f, 1.2f, d * 2), olive);
                for (int i = -3; i <= 3; i++)   // hazard dashes beside the vehicle
                    Scenery.Block(World, new Vector3(i * 1.4f, 0.01f, s * 2.6f), new Vector3(0.8f, 0.012f, 0.12f), Ui.Amber);
                Scenery.Block(World, new Vector3(s * 5.4f, 0.45f, d - 0.7f), new Vector3(2.4f, 0.9f, 0.7f), dark);        // workbench
                Scenery.Block(World, new Vector3(s * 5.4f, 0.93f, d - 0.7f), new Vector3(2.6f, 0.06f, 0.8f), steel);
                for (int i = 0; i < 6; i++)     // tools on the wall
                    Scenery.Block(World, new Vector3(s * 5.4f - 0.9f + i * 0.36f, 1.75f, d - 0.13f), new Vector3(0.06f, 0.3f + 0.05f * (i % 3), 0.04f), i % 2 == 0 ? steel : (Color)Ui.Signal);
            }

            // wall screen: a second interface document drawn into a texture
            var texture = new RenderTexture(1280, 600, 0) { name = "Wall screen" };
            var settings = Object.Instantiate(App.PanelSettings);
            settings.targetTexture = texture;
            settings.scaleMode = PanelScaleMode.ConstantPixelSize;
            settings.clearColor = true;
            _board = Ui.Box("board");
            App.NewDocument("Wall screen", settings, out _screen);
            _screen.gameObject.SetActive(false);
            Scenery.Block(World, new Vector3(0, 3.35f, d - 0.14f), new Vector3(6.1f, 2.95f, 0.06f), dark);
            var screen = GameObject.CreatePrimitive(PrimitiveType.Quad);
            Object.Destroy(screen.GetComponent<Collider>());
            screen.transform.SetParent(World, false);
            screen.transform.localPosition = new Vector3(0, 3.35f, d - 0.18f);
            screen.transform.localScale = new Vector3(5.9f, 5.9f * 600 / 1280, 1);
            screen.GetComponent<Renderer>().sharedMaterial = new Material(Resources.Load<Shader>("Shaders/Screen")) { mainTexture = texture };

            _reticle = Scenery.Block(World, Vector3.zero, Vector3.one * 0.04f, Ui.Signal, PrimitiveType.Sphere);
            _reticle.gameObject.SetActive(false);

            // arrow that bobs above the part to work on in guided mode
            _pointer = new GameObject("Pointer").transform;
            _pointer.SetParent(World, false);
            Scenery.Block(_pointer, new Vector3(0, 0.17f, 0), new Vector3(0.025f, 0.16f, 0.025f), Ui.Signal);
            foreach (var s in new[] { -1, 1 })
                Scenery.Block(_pointer, new Vector3(s * 0.035f, 0.055f, 0), new Vector3(0.025f, 0.12f, 0.025f), Ui.Signal).localRotation = Quaternion.Euler(0, 0, s * -40);
            _pointer.gameObject.SetActive(false);
        }

        protected override void Enter()
        {
            if (!_screen.gameObject.activeSelf) { _screen.gameObject.SetActive(true); App.Dress(_screen).Add(_board); }
            _proc = null;
            ShowVehicle();
            if (View) { View.ResetParts(); Prepare(); }   // a procedure left half done may have taken parts off
            StandBack();
            Render();
        }

        protected override void Leave() { if (App.Rig.Stereo) ToggleHeadset(); _screen.gameObject.SetActive(false); }

        protected override void ViewCreated() { View.Exploded = true; Prepare(); }

        public override void FleetChanged()
        {
            if (!View) Enter();
            else if (_proc != null && !Active) Render();   // the repair changes the vehicle's status
        }

        /// <summary>Hides what is in the way of the current procedure.</summary>
        private void Prepare()
        {
            View.Highlight(null);
            View.SetGhost(true, running: _proc != null && Steps.All(s => !s["part"].Str.StartsWith("running.")));
        }

        public void StandBack() { _goTo = null; App.Rig.Walk(new Vector3(0, 0, Room.yMin), 0, -4, Room); }

        public void GoToPart() => _goTo = Step["part"].Str;

        /// <summary>
        /// The best place to stand and look at a part: tries spots all around it and keeps the one that sees most of it.
        /// Null when the part is enclosed by others.
        /// </summary>
        private (Vector3 feet, Vector3 look)? Stance(string id)
        {
            Physics.SyncTransforms();
            const int n = 6;
            var b = View.BoundsOf(id);
            (Vector3, Vector3)? best = null;
            float most = 0;
            foreach (float away in new[] { 2.4f, 1.6f, 3.4f })
                for (int turn = 0; turn < 360; turn += 30)
                {
                    var feet = new Vector3(b.center.x, 0, b.center.z) + Quaternion.Euler(0, turn, 0) * new Vector3(0, 0, -away);
                    if (!Room.Contains(new Vector2(feet.x, feet.z))) continue;
                    var eye = feet + Vector3.up * Rig.EyeHeight;
                    var seen = new List<Vector3>();
                    for (int i = 0; i < n * n * n; i++)
                    {
                        var p = b.min + Vector3.Scale(b.size, new Vector3(i % n, i / n % n, i / n / n) / (n - 1f));
                        if (Physics.Raycast(eye, p - eye, out var h, 20) && h.collider.GetComponent<VehicleView.Piece>() is VehicleView.Piece hit && (hit.Part == id || hit.Comp == id)) seen.Add(h.point);
                    }
                    float score = seen.Count * (turn == 0 ? 1.5f : 1);   // facing the wall screen is preferred
                    if (score <= most) continue;
                    var middle = seen.Aggregate(Vector3.zero, (a, p) => a + p) / seen.Count;
                    (most, best) = (score, (feet, seen.OrderBy(p => (p - middle).sqrMagnitude).First()));
                }
            return best;
        }

        /// <summary>Stands the trainee in front of a part, looking at it.</summary>
        private void WalkTo(string id)
        {
            var c = View.BoundsOf(id).center;
            var (feet, target) = Stance(id) ?? (new Vector3(c.x, 0, Mathf.Clamp(c.z - 2.4f, Room.yMin, Room.yMax)), c);
            var look = Quaternion.LookRotation(target - (feet + Vector3.up * Rig.EyeHeight)).eulerAngles;
            App.Rig.Walk(feet, look.y, Mathf.DeltaAngle(0, look.x), Room);
        }

        /// <summary>
        /// The part a ray selects: the first one it meets. If the step's part is enclosed (a filter in its canister)
        /// and lies behind that one, the step's part is meant.
        /// </summary>
        private VehicleView.Piece Selected(Ray ray)
        {
            var first = App.Pick(ray);
            var part = Active ? Step["part"].Str : null;
            if (first == null || part == null || first.Part == part) return first;
            var behind = Physics.RaycastAll(ray, 20).Select(h => h.collider.GetComponent<VehicleView.Piece>()).FirstOrDefault(p => p && p.Part == part);
            if (!behind) return first;
            if (_enclosed == null && View.Settled) _enclosed = Stance(part) == null;
            return _enclosed == true ? behind : first;
        }

        /// <summary>
        /// A panel position where a click would hit the current step's part (or, with `other`, any other part);
        /// null when the part cannot be hit from where the trainee stands. Used by the self-test.
        /// </summary>
        public Vector2? Aim(bool other = false)
        {
            var part = Step["part"].Str;
            var b = other ? new Bounds(Vector3.up, new Vector3(5, 2, 2)) : View.BoundsOf(part);
            const int n = 12;
            for (int i = 0; i < n * n * n; i++)
            {
                var p = App.Rig.ToPanel(b.min + Vector3.Scale(b.size, new Vector3(i % n, i / n % n, i / n / n) / (n - 1f)));
                if (p is Vector2 at && Selected(App.Rig.PointerRay(at)) is VehicleView.Piece hit && (hit.Part == part) != other) return at;
            }
            return null;
        }

        /// <summary>True when nothing is moving any more and the trainee stands where asked.</summary>
        public bool Settled => View && View.Settled && _goTo == null;
        public bool Whole => View && View.Whole;

        // ---------- procedure ----------
        public void Begin(string proc, bool assess)
        {
            if (!View) { App.Toast("Waiting for the C# backend"); return; }
            _proc = Kb.Procedure(proc);
            _assess = assess;
            _step = _errors = _firstTry = 0;
            _missed = false;
            _started = Time.time;
            View.ResetParts();
            Prepare();
            _goTo = assess ? _proc["comp"].Str : Step["part"].Str;
            StepShown();
        }

        private void StepShown()
        {
            _enclosed = null;
            View.Highlight(Active && !_assess ? Step["part"].Str : null);
            Backend.Send(Node.Obj("type", "progress", "data", new Node.Raw(Node.Obj("proc", _proc["id"].Str, "title", _proc["title"].Str, "mode", _assess ? "assess" : "learn",
                "step", Mathf.Min(_step + 1, Steps.Count), "total", Steps.Count, "errors", _errors, "done", !Active, "score", !Active && _assess ? (object)Score : null))));
            Render();
        }

        private string Mode => _assess ? "assess" : "guided";
        public double Score => (double)_firstTry / Steps.Count;

        public override void Clicked(Ray ray) => Choose(Selected(ray));

        private void Choose(VehicleView.Piece piece)
        {
            if (!Active || piece == null) return;
            if (piece.Part == Step["part"].Str) { PerformStep(); return; }
            _errors++;
            _missed = true;
            Sound.Bad();
            App.Toast(_assess ? "Not that part. Read the step again." : $"That is the {Kb.PartName(piece.Part)}. Look for the {Kb.PartName(Step["part"].Str)}.");
            Render();
        }

        /// <summary>Completes the current step: moves the part if the step says so and goes on.</summary>
        public void PerformStep()
        {
            var s = Step;
            Sound.Click();
            if (!s["anim"].IsNull)
            {
                var dir = s["anim"]["dir"];
                View.MovePart(s["part"].Str, new Vector3(dir[0].F, dir[1].F, dir[2].F), s["anim"]["dist"].F, away: true);
            }
            else if (s["act"].Str == "install") View.MovePart(s["part"].Str, Vector3.zero, 0, away: false);
            if (!_missed) _firstTry++;
            _missed = false;
            _step++;
            StepShown();
            if (!Active) Finish();
        }

        private void Finish()
        {
            View.ResetParts();
            var repaired = _proc["faults"].Items.Select(f => f.Str).Contains(App.Vehicle["top"].Str);
            int seconds = Mathf.RoundToInt(Time.time - _started);
            Sound.Good();
            Run(() =>
            {
                var work = Report(repaired, seconds);
                App.Track(work);
                return work;
            });
        }

        private async System.Threading.Tasks.Task Report(bool repaired, int seconds)
        {
            await Backend.Post("/api/results", Node.Obj("kind", "procedure", "proc", _proc["id"].Str, "mode", _assess ? "assess" : "learn", "score", _assess ? (object)Score : null,
                "errors", _errors, "steps", Steps.Count, "seconds", seconds, "name", "Unity trainee", "role", "trainee"));
            if (!repaired) return;
            var fault = App.Vehicle["top"].Str;
            await Backend.Post($"/api/vehicles/{App.VehicleId}/repair", Node.Obj("fault", fault));
            await Backend.Refresh();
            App.Toast($"{App.Vehicle["name"].Str} repaired and returned to service");
        }

        public void ToggleHeadset()
        {
            bool on = !App.Rig.Stereo;
            App.Rig.SetStereo(on);
            App.SetImmersive(on);
            _reticle.gameObject.SetActive(on);
            _gazed = null;
        }

        public override void Tick()
        {
            if (_goTo != null && View && View.Settled) { WalkTo(_goTo); _goTo = null; }
            bool guide = View && Active && !_assess;
            _pointer.gameObject.SetActive(guide);
            if (guide)
            {
                var b = View.BoundsOf(Step["part"].Str);
                _pointer.rotation = Quaternion.Euler(0, App.Rig.transform.eulerAngles.y, 0);   // face the viewer
                _pointer.position = new Vector3(b.center.x, b.max.y + 0.06f + 0.03f * Mathf.Sin(Time.time * 4), b.center.z);
            }
            if (App.Rig.Stereo)
            {
                App.Tip(null);
                if (Input.GetKeyDown(KeyCode.Escape)) { ToggleHeadset(); return; }
                Gaze();
            }
            else App.Tip(!_assess && App.Hovered() is VehicleView.Piece p ? Kb.PartName(p.Part) : null);
        }

        /// <summary>Selects the part that has been looked at for a moment; the dot grows while it counts.</summary>
        private void Gaze()
        {
            var ray = App.Rig.GazeRay;
            bool hit = Physics.Raycast(ray, out var h, 20);
            var piece = Selected(ray);
            _reticle.position = hit ? h.point : ray.GetPoint(3);
            if (piece != _gazed) { _gazed = piece; _gazeStart = Time.time; }
            float t = piece && Active ? (Time.time - _gazeStart) / GazeTime : 0;
            _reticle.localScale = Vector3.one * Mathf.Lerp(0.03f, 0.1f, t);
            if (t >= 1) { _gazeStart = float.PositiveInfinity; Choose(piece); }   // once per look
        }

        // ---------- panel and wall screen ----------
        private void Render()
        {
            _toolbar.Clear();
            _toolbar.Add(Ui.Box("choice", Ui.Btn("Headset view", "small", () => { App.Toast("Esc to leave"); ToggleHeadset(); }), Ui.Btn("Step back", "small", StandBack),
                Active && !_assess ? Ui.Btn("Go to part", "small", GoToPart) : null));
            _content.Clear();
            if (_proc == null) RenderList(); else if (Active) RenderStep(); else RenderDone();
            RenderBoard();
        }

        private void RenderList()
        {
            _content.Add(Selector(Enter));
            var top = App.Vehicle?["top"].Str;
            var list = Ui.Plate(_content, "Procedures", "guided or assessed");
            foreach (var p in Kb.Root["procedures"].Items.OrderByDescending(p => p["faults"].Items.Any(f => f.Str == top)))
            {
                var id = p["id"].Str;
                bool needed = p["faults"].Items.Any(f => f.Str == top);
                list.Add(Ui.Box(needed ? "proc needed" : "proc", Ui.Text(p["title"].Str, "strong wrap"),
                    Ui.Text($"{id} · {p["steps"].Items.Count} steps · {p["mins"].Num:0} min{(needed ? " · needed on this vehicle" : "")}", "mono dim wrap"),
                    Ui.Box("line", Ui.Btn("Guided", "small", () => Begin(id, false)), Ui.Btn("Assess me", "small", () => Begin(id, true)))));
            }
        }

        private void RenderStep()
        {
            var s = Step;
            var body = Ui.Plate(_content, $"Step {_step + 1} of {Steps.Count}", $"{_proc["id"].Str} · {Mode}");
            body.Add(Ui.Text(s["t"].Str, "step wrap"));
            foreach (var (key, title) in new[] { ("warn", "WARNING"), ("caution", "CAUTION"), ("note", "NOTE") })
                if (!s[key].IsNull) body.Add(Ui.Box("notice " + key, Ui.Text(title, "notice-title"), Ui.Text(s[key].Str, "wrap")));
            if (!s["spec"].IsNull) body.Add(Ui.Text("Spec: " + s["spec"].Str, "mono wrap"));
            if (!s["tool"].IsNull) body.Add(Ui.Text("Tool: " + s["tool"].Str, "mono wrap"));
            body.Add(Ui.Text(_assess ? "Click the correct part on the vehicle." : $"Click the glowing part: {Kb.PartName(s["part"].Str)}", "cue wrap"));

            var plan = Ui.Plate(_content, _proc["title"].Str, _errors == 0 ? "" : $"{_errors} wrong picks");
            for (int i = 0; i < Steps.Count; i++)
                plan.Add(Ui.Text($"{i + 1}. {Kb.Root["actVerb"][Steps[i]["act"].Str].Str}{(_assess && i >= _step ? "" : " · " + Kb.PartName(Steps[i]["part"].Str))}",
                    i < _step ? "plan done" : i == _step ? "plan now" : "plan"));
            _content.Add(Ui.Btn("Leave procedure", "small", () => { _proc = null; View.ResetParts(); Prepare(); StandBack(); Render(); }));
        }

        private void RenderDone()
        {
            var body = Ui.Plate(_content, "Procedure complete", _proc["id"].Str);
            body.Add(Ui.Text(_proc["title"].Str, "h2 wrap"));
            body.Add(Ui.Box("kpis",
                _assess ? Ui.Kpi("Score", Ui.Pct(Score), "right first time", Score >= 0.8 ? Ui.Ok : Ui.Amber) : null,
                Ui.Kpi("Wrong picks", _errors.ToString(), ""), Ui.Kpi("Vehicle", App.Vehicle["status"].Str, App.Vehicle["name"].Str, Ui.StatusColor(App.Vehicle["status"].Str))));
            var id = _proc["id"].Str;
            body.Add(Ui.Box("line", Ui.Btn("Assess me", "primary", () => Begin(id, true)), Ui.Btn("All procedures", "", Enter), Ui.Btn("Digital twin", "", () => App.Go("twin"))));
        }

        /// <summary>The same step on the wall, readable in the headset where the side panel is hidden.</summary>
        private void RenderBoard()
        {
            _board.Clear();
            if (_proc == null)
            {
                _board.Add(Ui.Text("RATHA MAINTENANCE BAY", "board-head"));
                _board.Add(Ui.Text(App.Vehicle == null ? "" : $"{App.Vehicle["name"].Str} in the bay. Choose a procedure.", "board-text"));
                return;
            }
            _board.Add(Ui.Text(_proc["title"].Str.ToUpperInvariant(), "board-head"));
            if (!Active) { _board.Add(Ui.Text(_assess ? $"Complete. Score {Ui.Pct(Score)}" : "Complete.", "board-text")); return; }
            _board.Add(Ui.Text($"STEP {_step + 1} / {Steps.Count}{(Step["spec"].IsNull ? "" : "  ·  SPEC: " + Step["spec"].Str)}", "board-sub"));
            _board.Add(Ui.Text(Step["t"].Str, "board-text"));
            var hazard = !Step["warn"].IsNull ? "WARNING: " + Step["warn"].Str : !Step["caution"].IsNull ? "CAUTION: " + Step["caution"].Str : null;
            if (hazard != null) _board.Add(Ui.Text(hazard, "board-warn"));
        }
    }
}
