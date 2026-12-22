using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;
using UnityEngine.UIElements;

namespace Ratha
{
    /// <summary>Small builders for the interface. Looks live in Resources/Ratha.uss.</summary>
    public static class Ui
    {
        public static readonly Color Ok = new Color32(0x3F, 0x7D, 0x3A, 255), Amber = new Color32(0xD9, 0x9A, 0x1E, 255), Red = new Color32(0xB8, 0x35, 0x2A, 255),
            Ink = new Color32(0x1E, 0x21, 0x17, 255), Rule = new Color32(0xB8, 0xAE, 0x92, 255), Signal = new Color32(0xE8, 0x57, 0x1B, 255);

        public static Color StatusColor(string status) => status == "FMC" ? Ok : status == "PMC" ? Amber : Red;
        public static string StatusText(string status) => status == "FMC" ? "Fully mission capable" : status == "PMC" ? "Partially capable" : "Not mission capable";
        public static string Pct(double v, int digits = 0) => (v * 100).ToString("F" + digits) + "%";

        public static VisualElement Box(string classes, params VisualElement[] children)
        {
            var e = new VisualElement();
            AddClasses(e, classes);
            foreach (var c in children) if (c != null) e.Add(c);
            return e;
        }

        private static void AddClasses(VisualElement e, string classes)
        {
            foreach (var c in classes.Split(' ')) if (c != "") e.AddToClassList(c);
        }

        public static Label Text(string text, string classes = "")
        {
            var l = new Label(text) { enableRichText = false, pickingMode = PickingMode.Ignore };
            AddClasses(l, classes);
            return l;
        }

        public static Button Btn(string text, string classes, Action click)
        {
            var b = new Button(click) { text = text, focusable = false };
            b.RemoveFromClassList(Button.ussClassName);
            AddClasses(b, "btn " + classes);
            return b;
        }

        /// <summary>A titled card. Add content to the returned body.</summary>
        public static VisualElement Plate(VisualElement parent, string title, string figure = "")
        {
            var body = Box("plate-body");
            parent.Add(Box("plate", Box("plate-head", Text(title.ToUpperInvariant(), "plate-title"), Text(figure.ToUpperInvariant(), "fig")), body));
            return body;
        }

        public static VisualElement Kpi(string label, string value, string note, Color? color = null)
        {
            var v = Text(value, "kpi-value");
            if (color is Color c) v.style.color = c;
            return Box("kpi", Text(label.ToUpperInvariant(), "kpi-label"), v, Text(note, "kpi-note"));
        }

        public static VisualElement Status(string status)
        {
            var e = Box("pill", Box("dot"), Text(status, "pill-text"));
            e[0].style.backgroundColor = StatusColor(status);
            return e;
        }

        /// <summary>A labelled horizontal bar; `fraction` is clamped to 0..1.</summary>
        public static VisualElement Bar(string name, double fraction, string value, Color color)
        {
            var fill = Box("bar-fill");
            fill.style.width = Length.Percent(Mathf.Clamp01((float)fraction) * 100);
            fill.style.backgroundColor = color;
            return Box("bar", Text(name, "bar-name"), Box("bar-track", fill), Text(value, "bar-value"));
        }

        /// <summary>A row of buttons where one is active.</summary>
        public static VisualElement Choice(IEnumerable<(string Text, bool On, Action Click)> options) =>
            Box("choice", options.Select(o => (VisualElement)Btn(o.Text, o.On ? "small on" : "small", o.Click)).ToArray());
    }

    /// <summary>
    /// Trend of remaining useful life (line with its 90% band) or health over the recent history.
    /// One series, one axis; the last value is labelled.
    /// </summary>
    public sealed class TrendChart : VisualElement
    {
        private readonly float _max;
        private readonly string _unit;
        private readonly Color _color;
        private (float? Value, float Lo, float Hi)[] _points = Array.Empty<(float?, float, float)>();
        private readonly Label _last = Ui.Text("", "chart-last");

        public TrendChart(float max, string unit, Color color)
        {
            (_max, _unit, _color) = (max, unit, color);
            AddToClassList("chart");
            Add(Ui.Text(max.ToString("0") + unit, "chart-axis chart-top"));
            Add(Ui.Text("0", "chart-axis chart-bottom"));
            Add(_last);
            generateVisualContent += Draw;
        }

        public void Set(IEnumerable<(float? Value, float Lo, float Hi)> points)
        {
            _points = points.ToArray();
            var last = _points.LastOrDefault();
            _last.text = last.Value is float v ? "now " + v.ToString("0") + _unit : "";
            MarkDirtyRepaint();
        }

        private void Draw(MeshGenerationContext ctx)
        {
            var p = ctx.painter2D;
            const float left = 34;
            float w = contentRect.width - left - 6, h = contentRect.height - 12;
            Vector2 At(int i, float v) => new Vector2(left + w * i / Mathf.Max(1, _points.Length - 1), 6 + h * (1 - Mathf.Clamp01(v / _max)));

            p.lineWidth = 1; p.strokeColor = new Color(Ui.Rule.r, Ui.Rule.g, Ui.Rule.b, 0.6f);
            for (int g = 0; g <= 2; g++) { float y = 6 + h * g / 2; p.BeginPath(); p.MoveTo(new Vector2(left, y)); p.LineTo(new Vector2(left + w, y)); p.Stroke(); }

            // runs of consecutive points that have a value
            for (int a = 0; a < _points.Length; a++)
            {
                if (_points[a].Value == null) continue;
                int b = a;
                while (b + 1 < _points.Length && _points[b + 1].Value != null) b++;
                if (b > a)
                {
                    if (_points[b].Hi > _points[b].Lo)
                    {
                        p.fillColor = new Color(_color.r, _color.g, _color.b, 0.18f);
                        p.BeginPath(); p.MoveTo(At(a, _points[a].Hi));
                        for (int i = a + 1; i <= b; i++) p.LineTo(At(i, _points[i].Hi));
                        for (int i = b; i >= a; i--) p.LineTo(At(i, _points[i].Lo));
                        p.ClosePath(); p.Fill();
                    }
                    p.strokeColor = _color; p.lineWidth = 2; p.lineJoin = LineJoin.Round;
                    p.BeginPath(); p.MoveTo(At(a, _points[a].Value.Value));
                    for (int i = a + 1; i <= b; i++) p.LineTo(At(i, _points[i].Value.Value));
                    p.Stroke();
                }
                p.fillColor = _color; p.BeginPath(); p.Arc(At(b, _points[b].Value.Value), 3.5f, 0, 360); p.Fill();
                a = b;
            }
        }
    }
}
