using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using UnityEngine;
using UnityEngine.UIElements;

namespace Ratha
{
    /// <summary>
    /// Two tabs of the twin's panel: live sensor charts, "what if a sensor read differently", questions to the
    /// copilot, and the link to a phone. Kept apart from the assessment tab, which is rebuilt with every update,
    /// so typing and dragging are never interrupted.
    /// </summary>
    public sealed class TwinTools
    {
        public VisualElement Sensors { get; } = Ui.Box("");
        public VisualElement Talk { get; } = Ui.Box("");
        private readonly App _app;
        private readonly Action<Node> _imagined;   // tells the twin to colour the 3D model by an imagined assessment
        private readonly Action<Func<Task>> _run;

        public TwinTools(App app, Action<Func<Task>> run, Action<Node> imagined)
        {
            (_app, _run, _imagined) = (app, run, imagined);
            BuildSensors(); BuildWhatIf(); BuildAsk(); BuildPhone();
        }

        /// <summary>The user chose another vehicle, or opened the page.</summary>
        public void Reset()
        {
            _picked = false;
            _answer.text = "";
            ClearWhatIf();
            CountPhones();
        }

        // ---------- live sensors ----------
        private readonly LineChart _live = new LineChart(Ui.Signal);
        private readonly Label _liveName = Ui.Text("", "strong"), _liveNow = Ui.Text("", "mono");
        private IReadOnlyList<Node> _history = Array.Empty<Node>();
        private readonly List<Node> _sensors = Kb.Root["sensors"].Items.Where(s => !s["op"].Bool).ToList();
        private int _sensor;
        private bool _picked;   // the user chose the sensor; otherwise the most unusual one is shown
        private Node _meanZ;

        private string SensorId => _sensors[_sensor]["id"].Str;

        private void BuildSensors()
        {
            var plate = Ui.Plate(Sensors, "Live sensors", "last 120 h");
            plate.Add(Ui.Box("selector", Ui.Btn("<", "small", () => Step(-1)), Ui.Box("grow center", _liveName, _liveNow), Ui.Btn(">", "small", () => Step(1))));
            plate.Add(_live);
        }

        private void Step(int by)
        {
            _sensor = (_sensor + by + _sensors.Count) % _sensors.Count;
            _picked = true;
            ShowSensor();
            ClearWhatIf();
        }

        public void SetDetail(Node detail)
        {
            _history = detail["history"].Items;
            _meanZ = detail["assessment"]["meanZ"];
            if (!_picked)
            {
                var most = _meanZ.Fields.OrderByDescending(z => Math.Abs(z.Value.Num)).First().Key;
                _sensor = _sensors.FindIndex(s => s["id"].Str == most);
            }
            ShowSensor();
        }

        private void ShowSensor()
        {
            var s = _sensors[_sensor];
            _liveName.text = s["name"].Str;
            _whatName.text = "If " + char.ToLowerInvariant(s["name"].Str[0]) + s["name"].Str.Substring(1) + " read";
            if (_history.Count == 0) return;
            var values = _history.Select(h => h[SensorId].F).ToArray();
            double z = _meanZ[SensorId].Num;
            _liveNow.text = $"{values[values.Length - 1].ToString("F" + s["dp"].Num)} {s["unit"].Str}  ·  {z:+0.0;-0.0} sd from normal";
            _liveNow.style.color = Math.Abs(z) > 3 ? Ui.Red : Ui.Ink;
            _live.Set(values, (int)s["dp"].Num, s["unit"].Str);
        }

        // ---------- what if ----------
        // Wear lowers these sensors and raises all others. The slider only goes the way wear does: the AI has never
        // seen, say, a battery voltage far above normal, so its answer there would mean nothing.
        private static readonly HashSet<string> Falling = new HashSet<string> { "oil_p", "cool_lvl", "boost", "batt_v", "hyd_p" };
        private readonly Slider _shift = new Slider(0, 12) { focusable = false };
        private readonly Label _whatName = Ui.Text("", "strong"), _whatValue = Ui.Text("", "mono");
        private readonly VisualElement _whatResult = Ui.Box("");
        private int _asked;   // only the newest reply counts

        private void BuildWhatIf()
        {
            var plate = Ui.Plate(Sensors, "What if", "drag and watch the AI react");
            plate.Add(Ui.Box("line", _whatName, Ui.Box("grow"), _whatValue));
            plate.Add(_shift);
            plate.Add(Ui.Box("ends", Ui.Text("AS MEASURED", "fig"), Ui.Text("WORN", "fig")));
            plate.Add(_whatResult);
            _shift.AddToClassList("shift");
            _shift.RegisterValueChangedCallback(e => _run(() => Imagine(e.newValue)));
        }

        private void ClearWhatIf()
        {
            _asked++;
            _shift.SetValueWithoutNotify(0);
            _whatValue.text = "as measured";
            _whatResult.Clear();
            _imagined(null);
        }

        /// <summary>Moves the selected sensor `worse` standard deviations in the direction of wear and shows what the AI would say.</summary>
        public async Task Imagine(float worse)
        {
            int mine = ++_asked;
            var s = _sensors[_sensor];
            var r = await Backend.Post($"/api/vehicles/{_app.VehicleId}/whatif", Node.Obj("sensor", SensorId, "shift", Falling.Contains(SensorId) ? -worse : worse));
            if (mine != _asked) return;
            _whatValue.text = $"{r["value"].Num.ToString("F" + s["dp"].Num)} {s["unit"].Str}";
            var a = r["assessment"];
            _whatResult.Clear();
            _whatResult.Add(Ui.Box("line", Ui.Status(a["status"].Str), Ui.Text("AI: " + Kb.Fault(a["top"].Str)["name"].Str, "strong")));
            foreach (var p in a["probs"].Fields.OrderByDescending(p => p.Value.Num).Take(3))
                _whatResult.Add(Ui.Bar(Kb.Fault(p.Key)["name"].Str, p.Value.Num, Ui.Pct(p.Value.Num), p.Key == "NOM" ? Ui.Ok : Ui.Signal));
            _whatResult.Add(Ui.Btn("Back to measured values", "small", ClearWhatIf));
            _imagined(a);
            Imagined = a["top"].Str;
        }

        /// <summary>The fault the AI named in the last what-if.</summary>
        public string Imagined { get; private set; }

        // ---------- ask ----------
        private readonly TextField _question = new TextField { value = "" };
        private readonly Label _answer = Ui.Text("", "answer wrap"), _source = Ui.Text("", "fig");

        private void BuildAsk()
        {
            var plate = Ui.Plate(Talk, "Ask RATHA", "answers from live data");
            _question.AddToClassList("field"); _question.AddToClassList("one-line");
            _question.RegisterCallback<KeyDownEvent>(e => { if (e.keyCode == KeyCode.Return || e.keyCode == KeyCode.KeypadEnter) _run(() => Ask(_question.value)); }, TrickleDown.TrickleDown);
            plate.Add(_question);
            plate.Add(Ui.Box("line", Ui.Btn("Ask", "small primary", () => _run(() => Ask(_question.value))),
                Quick("Why is it failing?"), Quick("How do I fix it?"), Quick("How long will it last?")));
            plate.Add(_answer);
            plate.Add(_source);
        }

        private Button Quick(string q) => Ui.Btn(q, "small", () => _run(() => Ask(q)));

        public string Answer => _answer.text;

        public async Task Ask(string question)
        {
            if (string.IsNullOrWhiteSpace(question)) return;
            _question.SetValueWithoutNotify(question);
            _answer.text = "Thinking…"; _source.text = "";
            try
            {
                var r = await Backend.Post("/api/ask", Node.Obj("q", question, "vehicle", _app.VehicleId));
                _answer.text = r["answer"].Str;
                _source.text = r["source"].Str == "claude" ? "CLAUDE, FROM THE LIVE DATA" : "OFFLINE ANSWER, FROM THE LIVE DATA";
            }
            catch { _answer.text = ""; throw; }   // the page shows the reason
        }

        // ---------- phone ----------
        private readonly LineChart _shake = new LineChart(Ui.Ok);
        private readonly Label _phones = Ui.Text("", "dim wrap"), _shakeNow = Ui.Text("", "mono");
        private readonly List<float> _motion = new List<float>();

        private void BuildPhone()
        {
            var plate = Ui.Plate(Talk, "Phone", "same Wi-Fi");
            plate.Add(_phones);
            plate.Add(Ui.Box("line", Ui.Btn("Send to phone AR", "small", () => Cast(null)), Ui.Btn("Send to phone VR headset", "small", () => Cast("vr"))));
            plate.Add(_shakeNow);
            plate.Add(_shake);
            _shake.style.display = DisplayStyle.None;
        }

        private void Cast(string view)
        {
            var name = _app.Vehicle?["name"].Str;
            Backend.Send(Node.Obj("type", "cast", "payload", new Node.Raw(Node.Obj("vehicle", _app.VehicleId, "view", view, "label", $"{name} from the Unity app"))));
            _app.Toast($"{name} sent. Tap the message on the phone.");
            CountPhones();
        }

        private void CountPhones() => _run(async () =>
        {
            int n = (await Backend.Get("/api/presence")).Items.Count(c => c["device"].Str == "phone");
            _phones.text = n == 0 ? "No phone connected. Open the phone address from the backend window." : n == 1 ? "1 phone connected." : n + " phones connected.";
        });

        /// <summary>Starts or stops listening to the phone's vibration sensor.</summary>
        public void Listen(bool on)
        {
            Backend.Motion -= OnMotion;
            if (on) Backend.Motion += OnMotion;
            Backend.Send(Node.Obj("type", "sub", "topic", "motion", "on", on));
        }

        private void OnMotion(Node m)
        {
            _motion.AddRange(m["samples"].Items.Select(v => v.F));
            if (_motion.Count > 300) _motion.RemoveRange(0, _motion.Count - 300);
            var last = _motion.Skip(Math.Max(0, _motion.Count - 60)).ToArray();
            if (last.Length == 0) return;
            _shake.style.display = DisplayStyle.Flex;
            _shakeNow.text = $"Vibration {Mathf.Sqrt(last.Sum(v => v * v) / last.Length):0.00} m/s² RMS at {m["rate"].Num:0} Hz";
            _shake.Set(_motion.ToArray(), 1, "m/s²");
        }
    }

    /// <summary>One series over time; the axis fits the data.</summary>
    public sealed class LineChart : VisualElement
    {
        private readonly Color _color;
        private readonly Label _top = Ui.Text("", "chart-axis chart-top"), _bottom = Ui.Text("", "chart-axis chart-bottom");
        private float[] _values = Array.Empty<float>();
        private float _min, _max;

        public LineChart(Color color)
        {
            _color = color;
            AddToClassList("chart");
            Add(_top); Add(_bottom);
            generateVisualContent += Draw;
        }

        public void Set(float[] values, int decimals, string unit)
        {
            _values = values;
            _min = values.Min(); _max = values.Max();
            float room = Mathf.Max((_max - _min) * 0.1f, Mathf.Pow(10, -decimals));
            _min -= room; _max += room;
            _top.text = _max.ToString("F" + decimals) + " " + unit;
            _bottom.text = _min.ToString("F" + decimals);
            MarkDirtyRepaint();
        }

        private void Draw(MeshGenerationContext ctx)
        {
            if (_values.Length < 2) return;
            var p = ctx.painter2D;
            float w = contentRect.width - 8, top = 14, h = contentRect.height - 28;
            Vector2 At(int i) => new Vector2(2 + w * i / (_values.Length - 1), top + h * (1 - (_values[i] - _min) / (_max - _min)));
            p.lineWidth = 1; p.strokeColor = new Color(Ui.Rule.r, Ui.Rule.g, Ui.Rule.b, 0.6f);
            foreach (float y in new[] { top, top + h }) { p.BeginPath(); p.MoveTo(new Vector2(2, y)); p.LineTo(new Vector2(2 + w, y)); p.Stroke(); }
            p.strokeColor = _color; p.lineWidth = 1.6f; p.lineJoin = LineJoin.Round;
            p.BeginPath(); p.MoveTo(At(0));
            for (int i = 1; i < _values.Length; i++) p.LineTo(At(i));
            p.Stroke();
            p.fillColor = _color; p.BeginPath(); p.Arc(At(_values.Length - 1), 3.5f, 0, 360); p.Fill();
        }
    }
}
