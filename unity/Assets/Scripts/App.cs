using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using UnityEngine;
using UnityEngine.UIElements;

namespace Ratha
{
    /// <summary>One section of the app: a 3D scene plus a side panel.</summary>
    public abstract class Page
    {
        protected readonly App App;
        protected readonly Transform World;          // 3D content, active only while the page is open
        protected readonly VisualElement Panel = Ui.Box("page");   // side panel content
        protected readonly VisualElement Overlay = Ui.Box("overlay");  // drawn over the 3D view
        public readonly string Title, Figure;

        protected Page(App app, string title, string figure)
        {
            (App, Title, Figure) = (app, title, figure);
            World = new GameObject(title).transform;
            World.gameObject.SetActive(false);
            Overlay.pickingMode = PickingMode.Ignore;
        }

        public void Open(VisualElement panel, VisualElement stage)
        {
            World.gameObject.SetActive(true);
            panel.Add(Panel); stage.Add(Overlay);
            Enter();
        }

        public void Close()
        {
            Leave();
            Panel.RemoveFromHierarchy(); Overlay.RemoveFromHierarchy();
            World.gameObject.SetActive(false);
        }

        /// <summary>False once another page has been opened, for example while an answer was on its way.</summary>
        protected bool IsOpen => World.gameObject.activeSelf;

        protected virtual void Enter() { }
        protected virtual void Leave() { }
        public virtual void Tick() { }
        public virtual void FleetChanged() { }
        public virtual void AlertsChanged() { }
        public virtual void Clicked(Ray ray) { }

        // A click is a press and a release on the same element. Rebuilding the panel between the two
        // (live data arrives every second) would replace that element and lose the click, so while
        // the mouse button is down, rebuilds wait until it is released.
        private readonly Dictionary<string, Action> _later = new Dictionary<string, Action>();

        protected void Refresh(string what, Action rebuild)
        {
            if (Input.GetMouseButton(0)) _later[what] = rebuild;
            else { _later.Remove(what); rebuild(); }
        }

        public void RunWaiting()
        {
            if (_later.Count == 0 || Input.GetMouseButton(0)) return;
            var waiting = _later.Values.ToList();
            _later.Clear();
            foreach (var a in waiting) a();
        }

        /// <summary>Runs a backend call, showing a message instead of failing silently.</summary>
        protected async void Run(Func<Task> work)
        {
            try { await work(); }
            catch (Exception e) when (e is System.Net.Http.HttpRequestException || e is TaskCanceledException) { App.Toast("Backend not reachable: " + e.Message); }
        }
    }

    /// <summary>
    /// Entry point. The whole app is built from code, so any scene works. Command line:
    ///   -server http://host:port   backend address (default http://localhost:5173)
    ///   -quality high|standard     graphics level (default: chosen from the graphics card)
    ///   -page name                 first page: base (default), fleet, twin, diagnose or bay
    ///   -present                   start in presenter mode (Presenter.cs)
    ///   -tour folder               self-test: opens every page, saves screenshots, checks clicking, then quits (Tour.cs)
    /// </summary>
    public sealed partial class App : MonoBehaviour
    {
        public static readonly Color Paper = new Color32(0xE4, 0xDC, 0xC5, 255);

        public Rig Rig { get; private set; }
        public Light Sun { get; private set; }
        /// <summary>The self-test is running: the base starts no events by itself and ignores the keyboard.</summary>
        public bool Unattended { get; private set; }
        public PanelSettings PanelSettings { get; private set; }
        public string VehicleId { get; set; } = "B01";
        public Node Vehicle
        {
            get
            {
                if (_vehicleIn == Backend.Fleet && _vehicleId == VehicleId) return _vehicle;   // asked several times per frame
                (_vehicleIn, _vehicleId) = (Backend.Fleet, VehicleId);
                return _vehicle = Backend.Fleet["vehicles"].Items.FirstOrDefault(v => v["id"].Str == VehicleId);
            }
        }
        private Node _vehicle, _vehicleIn; private string _vehicleId;

        private VisualElement _root, _stage, _panel, _rail, _led;
        private Label _title, _figure, _clock, _online, _toast, _tip;
        private readonly Dictionary<string, Page> _pages = new Dictionary<string, Page>();
        private Page _page;
        private float _toastUntil;

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        private static void Boot() => new GameObject("RATHA").AddComponent<App>();

        private static string Argument(string name)
        {
            var args = Environment.GetCommandLineArgs();
            int i = Array.IndexOf(args, name);
            return i >= 0 && i + 1 < args.Length ? args[i + 1] : null;
        }

        private void Awake()
        {
            Application.runInBackground = true;
            SetQuality(Argument("-quality"));
            RenderSettings.ambientMode = UnityEngine.Rendering.AmbientMode.Flat;
            RenderSettings.ambientLight = new Color(0.62f, 0.60f, 0.55f);
            foreach (var c in FindObjectsByType<Camera>()) Destroy(c.gameObject);
            foreach (var l in FindObjectsByType<Light>()) Destroy(l.gameObject);
            var sun = Sun = new GameObject("Sun").AddComponent<Light>();
            sun.type = LightType.Directional;
            sun.color = new Color(1f, 0.96f, 0.88f);
            sun.intensity = 1.05f;
            sun.shadows = LightShadows.Soft;
            sun.shadowStrength = 0.75f;
            sun.transform.rotation = Quaternion.Euler(48, -35, 0);

            PanelSettings = Resources.Load<PanelSettings>("Panel");
            _root = NewDocument("UI", PanelSettings);
            BuildShell();
            Rig = new GameObject("Rig").AddComponent<Rig>();
            Rig.Init(_stage, Paper);
            Sound.Init(Rig.gameObject);
            Sound.Attach(_root);
            Rig.Clicked += ray => _page?.Clicked(ray);

            Unattended = Argument("-tour") != null;
            _pages["base"] = new BasePage(this);
            _pages["fleet"] = new FleetPage(this);
            _pages["twin"] = new TwinPage(this);
            _pages["diagnose"] = new DiagnosePage(this);
            _pages["bay"] = new BayPage(this);
            foreach (var (id, page) in _pages.Select(p => (p.Key, p.Value))) _rail.Add(RailButton(id, page.Title, _rail.childCount));

            BuildPresenter();

            Backend.FleetChanged += OnFleet;
            Backend.AlertRaised += OnAlert;
            Backend.AlertsChanged += OnAlerts;
            Backend.OnlineChanged += OnOnline;
            Backend.Start(Argument("-server") ?? "http://localhost:5173");
            Go(Argument("-page") ?? "base");
            OnOnline();
            if (Array.IndexOf(Environment.GetCommandLineArgs(), "-present") >= 0) StartCoroutine(PresentWhenOnline());
            if (Argument("-tour") is string folder) StartCoroutine(Tour(folder));
        }

        private System.Collections.IEnumerator PresentWhenOnline()
        {
            while (Vehicle == null) yield return null;
            StartStory();
        }

        private void OnDestroy()
        {
            Backend.FleetChanged -= OnFleet;
            Backend.AlertRaised -= OnAlert;
            Backend.AlertsChanged -= OnAlerts;
            Backend.OnlineChanged -= OnOnline;
            Backend.Stop();
        }

        /// <summary>"High" or "Standard"; chosen from the graphics card unless -quality high|standard says otherwise.</summary>
        public static string Quality { get; private set; }

        private static void SetQuality(string asked)
        {
            // a laptop's built-in graphics share its memory; a gaming card has its own
            var gpu = SystemInfo.graphicsDeviceName;
            bool shared = gpu.Contains("Intel") && !gpu.Contains("Arc") || gpu.Contains("Radeon(TM) Graphics") || gpu.Contains("Radeon Graphics");
            bool high = asked == "high" || (asked != "standard" && !shared && SystemInfo.graphicsMemorySize >= 3500);
            Quality = high ? "High" : "Standard";
            QualitySettings.vSyncCount = 0;
            QualitySettings.shadows = ShadowQuality.All;
            QualitySettings.anisotropicFiltering = AnisotropicFiltering.ForceEnable;
            QualitySettings.antiAliasing = high ? 8 : 4;
            QualitySettings.shadowResolution = high ? ShadowResolution.VeryHigh : ShadowResolution.High;
            QualitySettings.shadowDistance = high ? 110 : 80;   // the fleet is viewed from 55 m
            QualitySettings.lodBias = high ? 2 : 1;
            QualitySettings.shadowCascades = high ? 4 : 2;
            // high: as many frames as the screen shows (144 Hz panels are common on gaming laptops)
            Application.targetFrameRate = high ? Mathf.Clamp((int)System.Math.Round(Screen.currentResolution.refreshRateRatio.value), 60, 240) : 60;
            Debug.Log($"RATHA graphics: {gpu}, {SystemInfo.graphicsMemorySize} MB, quality {Quality}");
        }

        /// <summary>A UI document styled with the app's sheet.</summary>
        public static VisualElement NewDocument(string name, PanelSettings settings) => NewDocument(name, settings, out _);
        public static VisualElement NewDocument(string name, PanelSettings settings, out UIDocument doc)
        {
            var go = new GameObject(name);
            go.SetActive(false);   // the document needs its settings before it is enabled
            doc = go.AddComponent<UIDocument>();
            doc.panelSettings = settings;
            go.SetActive(true);
            return Dress(doc);
        }

        /// <summary>Gives a document that was just switched on the app's styles; its old content is gone by then.</summary>
        public static VisualElement Dress(UIDocument doc)
        {
            doc.rootVisualElement.styleSheets.Add(Resources.Load<StyleSheet>("Ratha"));
            doc.rootVisualElement.AddToClassList("root");
            return doc.rootVisualElement;
        }

        // ---------- shell ----------
        private void BuildShell()
        {
            _rail = Ui.Box("rail", Ui.Text("RATHA", "brand"));
            _led = Ui.Box("dot");
            _title = Ui.Text("", "title");
            _figure = Ui.Text("", "fig");
            _clock = Ui.Text("", "mono");
            _online = Ui.Text("", "mono");
            _stage = Ui.Box("stage");
            _tip = Ui.Text("", "tip");
            _toast = Ui.Text("", "toast");
            _stage.Add(_tip); _stage.Add(_toast);
            _tip.visible = _toast.visible = false;
            _panel = new ScrollView(ScrollViewMode.Vertical);
            _panel.AddToClassList("panel");
            var top = Ui.Box("top", _title, _figure, Ui.Box("grow"), _clock, Ui.Box("pill", _led, _online));
            _root.Add(_rail);
            _root.Add(Ui.Box("main", top, Ui.Box("body", _stage, _panel)));
        }

        private Button RailButton(string id, string title, int number)
        {
            var b = Ui.Btn("", "rail-btn", null);
            // the sidebar reacts on press, like a tab bar: nothing can come between press and release
            b.RegisterCallback<PointerDownEvent>(e => { if (e.button == 0) { Debug.Log("RATHA rail click " + id); Go(id); } }, TrickleDown.TrickleDown);
            b.name = "rail-" + id;
            b.Add(Ui.Text("0" + number, "rail-num"));
            b.Add(Ui.Text(title.ToUpperInvariant(), "rail-text"));
            return b;
        }

        public void Go(string id)
        {
            var clock = System.Diagnostics.Stopwatch.StartNew();
            Tip(null);
            if (id == "base") StopStory();   // the story never goes there, and both use the Space key
            _page?.Close();
            _page = _pages[id];
            _title.text = _page.Title.ToUpperInvariant();
            _figure.text = _page.Figure.ToUpperInvariant();
            foreach (var b in _rail.Query<Button>().ToList()) b.EnableInClassList("on", b.name == "rail-" + id);
            _page.Open(_panel, _stage);
            _toast.BringToFront();
            Backend.Send(Node.Obj("type", "page", "page", "unity/" + id));
            Debug.Log($"RATHA page {id} opened in {clock.ElapsedMilliseconds} ms");
        }

        /// <summary>Hides everything but the 3D view, for the headset mode.</summary>
        public void SetImmersive(bool on) => _root.EnableInClassList("immersive", on);
        /// <summary>Hides the panels but keeps the labels over the 3D view.</summary>
        public void SetWide(bool on) => _root.EnableInClassList("wide", on);

        public void Toast(string text)
        {
            _toast.text = text;
            _toast.visible = true;
            _toastUntil = Time.unscaledTime + 3.5f;
        }

        /// <summary>Shows a label beside the pointer; null hides it.</summary>
        public void Tip(string text)
        {
            _tip.visible = !string.IsNullOrEmpty(text);
            if (!_tip.visible) return;
            _tip.text = text;
            var p = _stage.WorldToLocal(new Vector2(Input.mousePosition.x, Screen.height - Input.mousePosition.y) / Screen.width * _root.layout.width);
            _tip.style.left = p.x + 16; _tip.style.top = p.y + 10;
        }

        /// <summary>The vehicle part under the pointer, if the pointer is over the 3D view.</summary>
        public VehicleView.Piece Hovered()
        {
            var ui = new Vector2(Input.mousePosition.x, Screen.height - Input.mousePosition.y) / Screen.width * _root.layout.width;
            if (_root.panel.Pick(ui) != _stage) return null;
            return Pick(Rig.Left.ScreenPointToRay(Input.mousePosition));
        }

        public static VehicleView.Piece Pick(Ray ray) =>
            Physics.Raycast(ray, out var hit, 100) ? hit.collider.GetComponent<VehicleView.Piece>() : null;

        // ---------- live data ----------
        private void OnFleet()
        {
            var f = Backend.Fleet;
            _clock.text = $"SIM +{f["simHours"].Num:0.0} h  ·  READINESS {Ui.Pct(f["readiness"].Num)}";
            _page?.FleetChanged();
            RenderCaption();
        }

        private static void OnAlert(Node alert) { if (alert["level"].Str != "info") Sound.Alarm(); }

        private void OnAlerts() => _page?.AlertsChanged();

        private void OnOnline()
        {
            _led.style.backgroundColor = Backend.Online ? Ui.Ok : Ui.Red;
            _online.text = Backend.Online ? "C# BACKEND ONLINE" : "WAITING FOR BACKEND  " + Backend.Url;
        }

        private float _frames, _worst, _since;

        private void Update()
        {
            PresenterKeys();
            if (_page is not TwinPage) Sound.Engine(null);
            _page?.RunWaiting();
            _page?.Tick();
            // a line every 5 s in Player.log, to see how smoothly each page runs
            _frames++; _worst = Mathf.Max(_worst, Time.unscaledDeltaTime); _since += Time.unscaledDeltaTime;
            if (_since >= 5)
            {
                Debug.Log($"RATHA perf {_page?.Title}: {_frames / _since:0} fps, slowest frame {_worst * 1000:0} ms");
                _frames = _worst = _since = 0;
            }
            if (_toast.visible && Time.unscaledTime > _toastUntil) _toast.visible = false;
        }
    }
}
