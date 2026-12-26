using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;
using UnityEngine.UIElements;

namespace Ratha
{
    /// <summary>
    /// The command base at full size: walk through it, drive and fire the tanks, fly the helicopter, start events. The twelve
    /// fleet vehicles standing here show what the AI on the C# backend says about them right now.
    /// The place is built by BaseWorld, what moves in it by BaseLife; this class is the visitor: keys, camera and labels.
    /// </summary>
    public sealed class BasePage : Page
    {
        private const float Reach = 3;
        private static readonly (string Id, string Text)[] Tasks =
        {
            ("drive", "Drive a vehicle 150 m"), ("hits", "Hit 3 targets on the range"), ("heli", "Fly the helicopter"), ("fire", "Put out an engine fire"),
            ("drone", "Inspect a vehicle with the drone"), ("tower", "Go up the control tower"), ("scramble", "Sound the scramble alarm"),
        };

        public BaseWorld Base { get; private set; }
        public BaseLife Life { get; private set; }
        private BaseFx _fx;
        public bool Ready => Life != null;

        // the visitor, in plan coordinates
        private Vector3 _feet = new Vector3(2, 0, 27);
        private bool _tower, _cab, _wide;
        private float _zoom = 13, _step, _messageUntil, _resultUntil, _pivotY;
        private string _promptKey, _hintKey;

        private readonly VisualElement _prompt = Ui.Box("base-prompt"), _hints = Ui.Box("base-hints"), _hud = Ui.Box("base-hud"), _message = Ui.Box("base-message"), _result = Ui.Box("base-result"), _cross = Ui.Box("base-cross"), _reload = Ui.Box("bar-fill");
        private readonly Label _messageTitle = Ui.Text("", "caption-title"), _messageText = Ui.Text("", "base-message-text"), _hudBig = Ui.Text("", "base-hud-big"), _hudSmall = Ui.Text("", "mono"), _loading = Ui.Text("Building the base…", "base-loading");
        private readonly VisualElement _kpis = Ui.Box("kpis"), _fleet, _tasks, _events;
        private readonly BaseMap _map;
        private readonly Dictionary<string, VisualElement> _tags = new Dictionary<string, VisualElement>();

        public BasePage(App app) : base(app, "Command base", "Fig 0 · Walk, drive, fire, fly")
        {
            var quick = Ui.Plate(Panel, "Start here", "click one");
            quick.Add(Ui.Box("chips", Ui.Btn("Drive a tank", "primary", () => QuickDrive()), Ui.Btn("Fire on the range", "primary", QuickRange), Ui.Btn("Fly the helicopter", "primary", QuickFly)));
            quick.Add(Ui.Text("Move with W A S D, look by dragging with the mouse. F: full view, the mouse then looks round directly. E or Esc gets you out of everything.", "wrap dim"));
            Panel.Add(_kpis);
            var map = Ui.Plate(Panel, "Map", "click to go there");
            map.Add(_map = new BaseMap(this));
            map.Add(Ui.Box("chips", Place("Hall", 2, 27, 0, 0), Place("Yard", -4, 40, 0, 90), Place("Tank parade", -30, 80, -70, 74), Place("Helipad", 50, 66, 62, 78), Place("Firing range", 6, 170, 0, 250), Ui.Btn("Tower top", "small", ClimbTower)));
            _events = Ui.Plate(Panel, "Make something happen", "events");
            _events.Add(Ui.Box("chips", Event("Scramble", l => l.Scramble()), Event("Flypast", l => l.Flypast()), Event("Engine fire", l => { StepOut(); l.StartFire(l.Nearest()); }), Event("Tank salvo", l => l.Salvo()), Event("Dust storm", l => l.Storm()),
                Event("Night / day", l => Base.Night = Base.Night > 0.5f ? 0 : 1), Event("Drone scan", l => l.Scan(l.Nearest())), Event("Helicopter tour", _ => QuickTour())));
            _fleet = Ui.Plate(Panel, "Fleet in the hall", "live · click to go there");
            _tasks = Ui.Plate(Panel, "Tasks", "for the visitor");
            _message.Add(_messageTitle); _message.Add(_messageText);
            _hud.Add(_hudBig); _hud.Add(_hudSmall); _hud.Add(Ui.Box("bar-track base-reload", _reload));
            foreach (var e in new[] { _cross, _hud, _prompt, _message, _result, _hints, _loading }) Overlay.Add(e);
            foreach (var e in new[] { _cross, _hud, _message, _result, _hints }) e.visible = false;
            _hints.pickingMode = _hud.pickingMode = _message.pickingMode = _cross.pickingMode = PickingMode.Ignore;
            ShowTasks();
        }

        private Button Place(string name, float x, float z, float toX, float toZ) => Ui.Btn(name, "small", () => GoTo(x, z, toX, toZ));
        private Button Event(string name, Action<BaseLife> run) => Ui.Btn(name, "small", () => { if (Ready) run(Life); });

        // ---------- opening and closing ----------
        protected override void Enter()
        {
            App.Rig.Fly(Yaw(_feet, new Vector3(-8, 0, 0)), 4, keep: Ready);
            App.Rig.SetLook(true);
            _shadowsBefore = QualitySettings.shadowDistance; QualitySettings.shadowDistance = App.Quality == "High" ? 150 : 62;
            if (Ready) { Base.Begin(); return; }
            RenderSettings.skybox = null;   // plain paper until the base's own sky is there
            App.StartCoroutine(Build());
        }
        private float _shadowsBefore;

        private IEnumerator Build()
        {
            yield return null; yield return null;   // lets the "building" text appear
            var clock = System.Diagnostics.Stopwatch.StartNew();
            Base = new BaseWorld(World, App.Sun);
            _fx = new BaseFx(World, App.Quality == "High");
            Life = new BaseLife(Base, _fx) { Tell = Tell, Scanned = ShowResult, Climb = ClimbTower, TaskDone = ShowTasks, OwnEvents = !App.Unattended };
            foreach (var m in Life.Fleet.Values)
            {
                var tag = Ui.Btn("", "tag", () => GoTo(m)); tag.Add(Ui.Box("dot")); tag.Add(Ui.Text(m.name, "tag-text")); tag[0].pickingMode = tag[1].pickingMode = PickingMode.Ignore;
                Overlay.Insert(0, tag); _tags[m.FleetId] = tag;
            }
            _loading.visible = false; _hints.visible = true;
            if (World.gameObject.activeSelf) Base.Begin();
            ShowFleet();
            Debug.Log($"RATHA base built in {clock.ElapsedMilliseconds} ms");
        }

        protected override void Leave()
        {
            SetWide(false);
            App.Rig.SetStereo(false); App.SetImmersive(false); App.Rig.SetLook(false);
            QualitySettings.shadowDistance = _shadowsBefore;
            if (!Ready) return;
            StepOut(); Life.Stop(); Base.End();
        }

        // ---------- places ----------
        private static float Yaw(Vector3 from, Vector3 to) => Mathf.Atan2(to.x - from.x, from.z - to.z) * Mathf.Rad2Deg;
        private static float YawOf(float heading) => 90 - heading * Mathf.Rad2Deg;

        /// <summary>Puts the visitor on foot somewhere, looking at a point.</summary>
        public void GoTo(float x, float z, float toX, float toZ)
        {
            if (!Ready) return;
            StepOut(); _tower = false; _result.visible = false;
            Life.Push(ref x, ref z, 0.45f);
            _feet = new Vector3(x, BaseWorld.GroundY(x, z), z);
            App.Rig.Face(Yaw(_feet, new Vector3(toX, 0, toZ)), 2);
        }

        public void GoTo(Machine m) { var a = BaseWorld.Ahead(m.A); GoTo(m.X + a.x * 7.5f - a.z * 3.5f, m.Z + a.z * 7.5f + a.x * 3.5f, m.X, m.Z); }
        public void GoToMap(float x, float z) { x = Mathf.Clamp(x, -200, 200); z = Mathf.Clamp(z, -120, 200); GoTo(x, z, x, z + 10); }

        public void ClimbTower()
        {
            if (!Ready) return;
            StepOut(); _tower = true; _result.visible = false; _feet = new Vector3(BaseWorld.Tower.x, BaseWorld.Tower.y, BaseWorld.Tower.z - 5);
            App.Rig.Face(Yaw(_feet, Vector3.zero), 10); Sound.Clunk(); Life.Done.Add("tower"); ShowTasks();
            Tell("CONTROL TOWER", "The whole base below you. Walk round the balcony; E takes the lift down.");
        }

        /// <summary>Into a vehicle of the fleet; without a number, the tank in the best condition.</summary>
        public void QuickDrive(string id = null) { if (!Ready) return; StepOut(); GetIn(id != null ? Life.Fleet[id] : Life.Fleet.Values.Where(m => m.Type == "MBT").OrderByDescending(m => m.Limp).First()); }
        /// <summary>Into the range tank, which is put back on the firing line first: the last visitor may have driven it away.</summary>
        public void QuickRange()
        {
            if (!Ready) return;
            StepOut();
            var tank = Life.Machines.First(m => m.name == "Range tank");
            tank.Park(); GetIn(tank); App.Rig.Face(YawOf(tank.A), 3);
            Tell("ON THE RANGE", $"{(App.Rig.Locked ? "Move" : "Drag")} the mouse to put the mark on a target, then Space or click. Hits so far: {Life.Hits}");
        }
        public void QuickFly() { if (!Ready || Life.Flying) return; StepOut(); Life.Board(); BoardView(); }

        public void QuickTour() { QuickFly(); if (Ready && !Life.OnTour) Life.SwapPilot(); }
        public bool OnTower => _tower;

        /// <summary>Turns the view to a point of the plan.</summary>
        public void LookAt(Vector3 at) { var d = at - Life.Eye; App.Rig.Face(Yaw(Life.Eye, at), -Mathf.Atan2(d.y, new Vector2(d.x, d.z).magnitude) * Mathf.Rad2Deg); }

        private void GetIn(Machine m) { _tower = false; Life.Drop(); Life.Drive(m); if (Life.Driven) { App.Rig.Face(YawOf(m.A), 8); _pivotY = m.transform.position.y; Sound.Good(); } }
        private void BoardView() { _tower = false; _pivotY = Life.HeliAt.y; App.Rig.Face(YawOf(Life.HeliHeading), 10); }

        /// <summary>Out of whatever the visitor sits in or carries. Always possible, takes effect at once.</summary>
        public bool StepOut()
        {
            if (!Ready) return false;
            if (!Life.Driven && !Life.Flying) { bool held = Life.Holding; Life.Drop(); return held; }
            if (Life.Driven) _feet = Life.GetOut();
            if (Life.Flying) _feet = Life.LeaveHeli();
            App.Rig.Pitch = 0;
            return true;
        }

        private void Inspect(Machine m, string page) { App.VehicleId = m.FleetId; App.Go(page); }

        private void SetWide(bool on)
        {
            _wide = on; App.SetWide(on); App.Rig.Lock(on);
            if (on) Tell("FULL VIEW", "The mouse looks round. F or Esc brings the panels back.");
        }

        public void ToggleHeadset()
        {
            bool on = !App.Rig.Stereo; if (on) SetWide(false);
            App.SetImmersive(on); App.Rig.SetStereo(on); App.Rig.Lock(on);
            if (on) App.Toast("H or Esc leaves the headset view");   // the page's own messages are hidden in it
        }

        // ---------- every frame ----------
        public override void Tick()
        {
            if (!Ready) return;
            float dt = Mathf.Min(Time.deltaTime, 0.05f);
            bool keys = !App.Presenting && !App.Unattended;
            float Axis(KeyCode a, KeyCode b, KeyCode c, KeyCode d) => !keys ? 0 : (Input.GetKey(a) || Input.GetKey(b) ? 1 : 0) - (Input.GetKey(c) || Input.GetKey(d) ? 1 : 0);
            var stick = new Vector2(Axis(KeyCode.D, KeyCode.RightArrow, KeyCode.A, KeyCode.LeftArrow), Axis(KeyCode.W, KeyCode.UpArrow, KeyCode.S, KeyCode.DownArrow)) + Stick;
            bool space = keys && Input.GetKey(KeyCode.Space), shift = keys && (Input.GetKey(KeyCode.LeftShift) || Input.GetKey(KeyCode.RightShift));
            if (keys) Keys();
            if (!World.gameObject.activeSelf) return;   // a key opened another page

            var rig = App.Rig;
            Life.Look = BaseWorld.Place(rig.Look);
            if (Life.Driven && !Life.Holding && space && Life.Reload <= 0 && _shot <= 0 && Life.Driven.Type == "MBT") { Life.Shoot(); _shot = 0.6f; }
            _shot -= dt;
            if (Life.Flying && !Life.OnTour) rig.Yaw += stick.x * 62 * dt;
            Life.Tick(dt, Life.Driven || Life.Flying ? stick : Vector2.zero, (space ? 1 : 0) - (shift ? 1 : 0) + Lift, Life.Holding && (space || rig.Pressed || Trigger));
            if (Life.Driven) rig.Yaw -= Life.Turned * Mathf.Rad2Deg; else if (Life.Flying) rig.Yaw -= Life.HeliTurned * Mathf.Rad2Deg;
            else Walk(dt, stick, shift);

            rig.Eye = BaseWorld.Place(Life.Eye = Camera(rig));
            Base.Tick(dt, Life.Eye);
            _fx.Tick(dt);
            ShowPrompt(); ShowHud(); ShowTags();
            if (_message.visible && Time.unscaledTime > _messageUntil) _message.visible = false;
            if (_result.visible && Time.unscaledTime > _resultUntil) _result.visible = false;
            _map.MarkDirtyRepaint();
        }
        private float _shot;
        /// <summary>Held controls for the self-test, added to the keys.</summary>
        public Vector2 Stick; public float Lift; public bool Trigger;

        private void Keys()
        {
            if (Input.GetKeyDown(KeyCode.Escape)) Escape();
            if (Input.GetKeyDown(KeyCode.F)) { if (App.Rig.Stereo) ToggleHeadset(); SetWide(!_wide); }
            if (Input.GetKeyDown(KeyCode.H)) ToggleHeadset();
            if (Input.GetKeyDown(KeyCode.C)) _cab = !_cab;
            if (Input.GetKeyDown(KeyCode.N)) Base.Night = Base.Night > 0.5f ? 0 : 1;
            if (Input.GetKeyDown(KeyCode.T)) Life.SwapPilot();
            if (Input.GetKeyDown(KeyCode.E)) Use();
            else if (!Life.Driven && !Life.Flying && NearMachine() is Machine m && m.FleetId != null)
            {
                if (Input.GetKeyDown(KeyCode.G)) Life.Scan(m);
                else if (Input.GetKeyDown(KeyCode.I)) Inspect(m, "twin");
                else if (Input.GetKeyDown(KeyCode.R)) Inspect(m, "bay");
            }
            if (App.Rig.Locked && Input.GetMouseButtonDown(0)) Clicked(App.Rig.GazeRay);
        }

        /// <summary>The Esc key: out of the headset view and the vehicle in one press, then out of the full view, then down from the tower.</summary>
        public void Escape()
        {
            bool head = App.Rig.Stereo; if (head) ToggleHeadset();
            if (StepOut() || head) return;
            if (_wide) SetWide(false); else if (_tower) Use();
        }

        /// <summary>The E key: out if inside something, otherwise use what is closest.</summary>
        public void Use()
        {
            if (StepOut()) return;
            if (_tower) { GoTo(BaseWorld.Tower.x, BaseWorld.Tower.z - 7, BaseWorld.Tower.x, 60); return; }
            if (NearSpot() is BaseLife.Spot s) { s.Run(); if (Life.Flying) BoardView(); }
            else if (NearMachine() is Machine m) GetIn(m);
        }

        private BaseLife.Spot NearSpot() => _tower ? null : Life.Spots.Where(s => s.On() && Flat(s.At() - _feet) < s.Reach).OrderBy(s => Flat(s.At() - _feet)).FirstOrDefault();
        private static float Flat(Vector3 d) => new Vector2(d.x, d.z).magnitude;

        private Machine NearMachine()
        {
            if (_tower || Life.Holding) return null;
            Machine best = null; float near = Reach;
            foreach (var m in Life.Machines)
            {
                float dx = _feet.x - m.X, dz = _feet.z - m.Z; if (Mathf.Abs(dx) + Mathf.Abs(dz) > 14 || Life.InConvoy(m)) continue;
                var a = BaseWorld.Ahead(m.A);
                float d = Mathf.Max(Mathf.Abs(dx * a.x + dz * a.z) - m.HalfLength, Mathf.Abs(-dx * a.z + dz * a.x) - m.HalfWidth);
                if (d < near) { near = d; best = m; }
            }
            return best;
        }

        private void Walk(float dt, Vector2 stick, bool run)
        {
            var ahead = new Vector3(Life.Look.x, 0, Life.Look.z).normalized; var right = Vector3.Cross(ahead, Vector3.up);
            // arrow keys left and right turn, so the base can be walked without a mouse
            float turn = App.Presenting ? 0 : (Input.GetKey(KeyCode.RightArrow) ? 1 : 0) - (Input.GetKey(KeyCode.LeftArrow) ? 1 : 0);
            App.Rig.Yaw += turn * 80 * dt; stick.x -= turn;
            var move = Vector3.ClampMagnitude(ahead * stick.y + right * stick.x, 1) * ((run ? 9 : 4) * dt);
            _feet += move;
            if (_tower)
            {
                var c = BaseWorld.Tower; float dx = _feet.x - c.x, dz = _feet.z - c.z, d = Mathf.Max(0.01f, Mathf.Sqrt(dx * dx + dz * dz)), r = Mathf.Clamp(d, 4.2f, 5.5f);
                _feet = new Vector3(c.x + dx / d * r, c.y, c.z + dz / d * r);
            }
            else
            {
                Life.Push(ref _feet.x, ref _feet.z, 0.42f);
                _feet.x = Mathf.Clamp(_feet.x, -230, 230); _feet.z = Mathf.Clamp(_feet.z, -150, 415); _feet.y = BaseWorld.GroundY(_feet.x, _feet.z);
            }
            _step = move.sqrMagnitude > 0 ? _step + dt * (run ? 13 : 8.5f) : 0;
        }

        /// <summary>Where the eye is, in plan coordinates.</summary>
        private Vector3 Camera(Rig rig)
        {
            var look = Life.Look;
            if (!Life.Driven && !Life.Flying || _cab || rig.Stereo) rig.Zoom = 0;   // the wheel only counts in the view from outside
            if (!Life.Driven && !Life.Flying) return _feet + Vector3.up * (Rig.EyeHeight + 0.028f * Mathf.Sin(_step));
            if (_cab || rig.Stereo) return Life.Driven ? Life.Seat : Life.HeliSeat;
            if (rig.Zoom != 0) { _zoom = Mathf.Clamp(_zoom * (1 + rig.Zoom * 0.04f), 7, 34); rig.Zoom = 0; }
            var p = Life.Driven ? BaseWorld.Place(Life.Driven.transform.position) : Life.HeliAt;
            _pivotY += (p.y - _pivotY) * (1 - Mathf.Exp(-Time.deltaTime * 7)); p.y = Life.Flying ? p.y : _pivotY;
            p += Vector3.up * (Life.Driven ? 4 : 5);
            float far = _zoom * (Life.Flying ? 1.5f : 1);
            // comes closer when a wall, roof or hill is in the way
            bool inside = Mathf.Abs(p.x) < BaseWorld.HallX && Mathf.Abs(p.z) < BaseWorld.HallZ; float free = far;
            for (float d = 1; d <= far; d += 0.5f)
            {
                var q = p - look * d;
                bool stop = q.y < BaseWorld.GroundY(q.x, q.z) + 0.5f || inside && q.y > BaseWorld.HallTop - 3 && Mathf.Abs(q.z) < BaseWorld.HallZ + 1;
                if (!stop) foreach (var b in Base.Blocks) if (b.Top > 6 && q.y < b.Top && q.x > b.X0 - 0.4f && q.x < b.X1 + 0.4f && q.z > b.Z0 - 0.4f && q.z < b.Z1 + 0.4f) { stop = true; break; }
                if (!stop) continue;
                free = Mathf.Max(1, d - 0.7f); break;
            }
            _far = free < _far ? free : Mathf.Lerp(_far, free, 1 - Mathf.Exp(-Time.deltaTime * 4));
            return p - look * _far;
        }
        private float _far = 13;

        public override void Clicked(Ray ray)
        {
            if (!Ready || Life.Holding) return;
            if (Life.Driven) { Life.Shoot(); return; }
            if (Life.Flying || !Physics.Raycast(ray, out var hit, 160)) return;
            var m = hit.collider.GetComponent<Machine>();
            if (m && Flat(new Vector3(m.X, 0, m.Z) - _feet) > 10) GoTo(m);
        }

        // ---------- labels over the view ----------
        public void Tell(string title, string text)
        {
            _messageTitle.text = title; _messageText.text = text; _message.visible = true; _messageUntil = Time.unscaledTime + 5.5f;
        }

        private void ShowPrompt()
        {
            // rebuilt only when it changes, so a click on one of its buttons is not lost
            var spot = Life.Driven || Life.Flying || Life.Holding ? null : NearSpot(); var machine = spot == null && !Life.Driven && !Life.Flying ? NearMachine() : null;
            string key = Life.Driven ? "out " + Life.Driven.name : Life.Flying ? "heli " + Life.OnTour : Life.Holding ? "bottle" : _tower ? "tower" : spot != null ? "spot " + spot.Name : machine ? "machine " + machine.name + machine.Info?["status"].Str : "";
            if (key == _promptKey) return;
            _promptKey = key; _prompt.Clear(); _prompt.visible = key != "";
            void Button(string k, string text, Action run, bool main = false) => _prompt.Add(Ui.Btn(k + "   " + text, main ? "primary" : "", run));
            if (Life.Driven) Button("E", "Get out", () => StepOut(), true);
            else if (Life.Flying) { Button("E", "Get out now", () => StepOut(), true); Button("T", Life.OnTour ? "Fly it myself" : "Guided tour", Life.SwapPilot); }
            else if (Life.Holding) Button("E", "Put it down", () => StepOut());
            else if (_tower) Button("E", "Take the lift down", Use, true);
            else if (spot != null) { _prompt.Add(Ui.Text(spot.Name.ToUpperInvariant(), "base-prompt-name")); Button("E", spot.Use, Use, true); }
            else if (machine)
            {
                _prompt.Add(Ui.Text(machine.Label.ToUpperInvariant(), "base-prompt-name"));
                if (machine.Info != null) _prompt.Add(Ui.Status(machine.Info["status"].Str));
                Button("E", "Drive", Use, true);
                if (machine.FleetId == null) return;
                Button("I", "Digital twin", () => Inspect(machine, "twin")); Button("R", "Repair", () => Inspect(machine, "bay")); Button("G", "Drone scan", () => Life.Scan(machine));
            }
        }

        private void ShowHud()
        {
            bool gun = Life.Driven && Life.Driven.Type == "MBT";
            _cross.visible = gun || Life.Holding || App.Rig.Locked; _cross.EnableInClassList("hot", gun && Life.RangeClear && Life.Reload <= 0);
            _hud.visible = Life.Driven || Life.Flying || Life.Burning;
            _reload.parent.style.display = gun || Life.Burning ? DisplayStyle.Flex : DisplayStyle.None;
            string hints;
            if (Life.Driven)
            {
                Set(_hudBig, $"{Mathf.Abs(Life.Driven.V) * 3.6f:0} km/h"); Set(_hudSmall, Life.Driven.Label + (gun ? Life.RangeClear ? Life.Reload > 0 ? "  ·  LOADING" : "  ·  GUN READY" : "  ·  GUN SAFE" : ""));
                _reload.style.width = Length.Percent(100 * (1 - Life.Reload / 2.2f));
                hints = "W A S D drive   ·   " + (App.Rig.Locked ? "mouse aims" : "drag to aim (F: mouse aims)") + (gun ? "   ·   SPACE or click fire" : "") + "   ·   C cab view   ·   wheel zoom   ·   E or ESC get out";
            }
            else if (Life.Flying)
            {
                Set(_hudBig, $"{Life.HeliHeight:0} m"); Set(_hudSmall, $"{Life.HeliSpeed * 3.6f:0} km/h  ·  {(Life.OnTour ? "GUIDED TOUR" : "YOU ARE FLYING")}");
                hints = Life.OnTour ? "T fly it myself   ·   C cabin view   ·   E or ESC get out at once" : "W ahead   ·   A D or " + (App.Rig.Locked ? "mouse" : "drag") + " turn   ·   SPACE climb   ·   SHIFT descend   ·   T guided tour   ·   C cabin view   ·   E or ESC get out at once";
            }
            else
            {
                if (Life.Burning) { Set(_hudBig, $"Fire {Life.Heat * 100:0}%"); Set(_hudSmall, $"{Flat(Life.FireAt - _feet):0} m away"); _reload.style.width = Length.Percent(100 * Life.Heat); }
                hints = Life.Holding ? "hold the left mouse button or SPACE to spray   ·   ESC put it down" : "W A S D walk   ·   SHIFT run   ·   drag to look   ·   E use   ·   F full view   ·   H headset view   ·   N night";
            }
            if (hints == _hintKey) return;
            _hintKey = hints; _hints.Clear(); _hints.Add(Ui.Text(hints, "mono"));
        }
        private static void Set(Label l, string text) { if (l.text != text) l.text = text; }

        private void ShowTags()
        {
            foreach (var m in Life.Fleet.Values)
            {
                var at = m == Life.Driven || (Life.Eye - new Vector3(m.X, 0, m.Z)).sqrMagnitude > 75 * 75 || App.Rig.Stereo ? null : App.Rig.ToStage(m.transform.position + Vector3.up * 4.2f);
                var tag = _tags[m.FleetId]; if (tag.visible != at.HasValue) tag.visible = at.HasValue;
                tag.pickingMode = Life.Driven || Life.Flying || Life.Holding ? PickingMode.Ignore : PickingMode.Position;   // aiming across a label must not leave the vehicle
                if (at is Vector2 p) tag.style.translate = new Translate(p.x, p.y);
            }
        }

        /// <summary>What the drone found out: the AI's current verdict on the vehicle.</summary>
        private void ShowResult(Machine m)
        {
            var v = m.Info; _result.Clear();
            if (v == null) { Tell("SCAN COMPLETE", "The backend is not connected, so there is no diagnosis."); return; }
            _result.Add(Ui.Box("pill", Ui.Text("SCAN · " + m.Label.ToUpperInvariant(), "h2 grow"), Ui.Status(v["status"].Str)));
            _result.Add(Ui.Text(v["faulty"].Bool ? $"The AI is {Ui.Pct(v["topProb"].Num)} sure: {Kb.Fault(v["top"].Str)["name"].Str.ToLowerInvariant()}." : "All sensor readings look normal.", "wrap"));
            _result.Add(Ui.Bar("Health", v["hi"].Num, Ui.Pct(v["hi"].Num), Ui.StatusColor(v["status"].Str)));
            if (!v["rul"].IsNull) _result.Add(Ui.Text($"About {v["rul"]["mean"].Num:0} engine hours left before failure.", "wrap dim"));
            _result.Add(Ui.Box("choice", Ui.Btn("Digital twin", "small primary", () => Inspect(m, "twin")), Ui.Btn("Repair", "small", () => Inspect(m, "bay")), Ui.Btn("Close", "small", () => _result.visible = false)));
            _result.visible = true; _resultUntil = Time.unscaledTime + 20;
        }
        public bool ResultShown => _result.visible;

        // ---------- side panel ----------
        public override void FleetChanged() => Refresh("fleet", ShowFleet);

        private void ShowFleet()
        {
            var f = Backend.Fleet; var vehicles = f["vehicles"].Items;
            if (vehicles.Count == 0) { _fleet.Clear(); _fleet.Add(Ui.Text("Waiting for the C# backend. The base works without it, but shows no live status.", "wrap dim")); return; }
            _kpis.Clear();
            _kpis.Add(Ui.Kpi("Readiness", Ui.Pct(f["readiness"].Num), "live"));
            foreach (var s in new[] { "FMC", "PMC", "NMC" }) _kpis.Add(Ui.Kpi(s, f["counts"][s].Num.ToString("0"), Ui.StatusText(s).ToLowerInvariant(), Ui.StatusColor(s)));
            _fleet.Clear();
            foreach (var v in vehicles.OrderBy(v => v["hi"].Num))
            {
                var id = v["id"].Str;
                if (Ready && Life.Fleet.TryGetValue(id, out var m)) { m.Info = v; _tags[id][0].style.backgroundColor = Ui.StatusColor(v["status"].Str); Set((Label)_tags[id][1], v["name"].Str); }
                var row = Ui.Btn("", "row", () => { if (Ready && Life.Fleet.TryGetValue(id, out var to)) GoTo(to); });
                row.Add(Ui.Status(v["status"].Str));
                row.Add(Ui.Box("grow", Ui.Text(v["name"].Str, "row-title"), Ui.Text(v["faulty"].Bool ? Kb.Fault(v["top"].Str)["name"].Str : "No fault detected", "row-note")));
                row.Add(Ui.Text(Ui.Pct(v["hi"].Num), "mono strong"));
                _fleet.Add(row);
            }
        }

        private void ShowTasks()
        {
            _tasks.Clear();
            foreach (var (id, text) in Tasks) { bool done = Ready && Life.Done.Contains(id); _tasks.Add(Ui.Text((done ? "✓  " : "–  ") + text, done ? "plan done" : "plan")); }
        }

        /// <summary>The base from above, the firing range at the top; a click goes there.</summary>
        private sealed class BaseMap : VisualElement
        {
            private const float Left = 150, Top = 205, Width = 300, Height = 285;   // metres
            private readonly BasePage _page;

            public BaseMap(BasePage page)
            {
                _page = page; AddToClassList("base-map");
                generateVisualContent += Draw;
                RegisterCallback<PointerDownEvent>(e => { var p = e.localPosition; float k = Width / contentRect.width; _page.GoToMap(Left - p.x * k, Top - p.y * k); });
            }

            private Vector2 At(float x, float z) { float k = contentRect.width / Width; return new Vector2((Left - x) * k, (Top - z) * k); }

            private void Draw(MeshGenerationContext c)
            {
                var g = c.painter2D; float k = contentRect.width / Width;
                void Box(float x0, float x1, float z0, float z1, Color color) { g.fillColor = color; g.BeginPath(); g.MoveTo(At(x0, z0)); g.LineTo(At(x1, z0)); g.LineTo(At(x1, z1)); g.LineTo(At(x0, z1)); g.ClosePath(); g.Fill(); }
                void Dot(float x, float z, float r, Color color) { g.fillColor = color; g.BeginPath(); g.Arc(At(x, z), r, 0, 360); g.Fill(); }
                Box(-116, 116, 30, 118, new Color(0.78f, 0.74f, 0.62f)); Box(-10, 10, 30, 190, new Color(0.78f, 0.74f, 0.62f));
                g.strokeColor = new Color(0.42f, 0.40f, 0.33f); g.lineWidth = 5; g.BeginPath();
                for (int i = 0; i <= 90; i++) { var p = BaseWorld.RoadAt(i * 10.02f); if (i == 0) g.MoveTo(At(p.X, p.Z)); else g.LineTo(At(p.X, p.Z)); }
                g.ClosePath(); g.Stroke();
                if (!_page.Ready) return;
                foreach (var b in _page.Base.Blocks) if (b.Top > 2 && b.Top < 19 || b.Top > 22) Box(b.X0, b.X1, b.Z0, b.Z1, new Color(0.50f, 0.49f, 0.38f));
                Box(-48, 48, -30, 30, new Color(0.62f, 0.60f, 0.46f));
                g.strokeColor = Ui.Ink; g.lineWidth = 1.2f; g.BeginPath(); g.Arc(At(62, 78), 13 * k, 0, 360); g.Stroke();
                foreach (var m in _page.Life.Machines) if (m.FleetId == null) Dot(m.X, m.Z, 1.8f, new Color(0.24f, 0.27f, 0.16f));
                foreach (var m in _page.Life.Fleet.Values) Dot(m.X, m.Z, 3.4f, m.Info == null ? Ui.Rule : Ui.StatusColor(m.Info["status"].Str));
                Dot(_page.Life.HeliAt.x, _page.Life.HeliAt.z, 3.2f, Ui.Ink);
                // the visitor: an arrow in the direction of the view
                var eye = _page.Life.Driven ? new Vector3(_page.Life.Driven.X, 0, _page.Life.Driven.Z) : _page.Life.Flying ? _page.Life.HeliAt : _page._feet;
                var o = At(eye.x, eye.z); var d = new Vector2(-_page.Life.Look.x, -_page.Life.Look.z).normalized; var s = new Vector2(-d.y, d.x);
                g.fillColor = Ui.Signal; g.strokeColor = Color.white; g.lineWidth = 1.5f;
                g.BeginPath(); g.MoveTo(o + d * 9); g.LineTo(o - d * 6 + s * 5.5f); g.LineTo(o - d * 3); g.LineTo(o - d * 6 - s * 5.5f); g.ClosePath(); g.Fill(); g.Stroke();
            }
        }
    }
}
