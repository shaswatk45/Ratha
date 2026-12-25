using System;
using System.Linq;
using Ratha;
using UnityEditor;
using UnityEngine;

/// <summary>Editor window with the live state of the fleet from the C# backend. Menu: RATHA > Live data.</summary>
public sealed class LiveWindow : EditorWindow
{
    private static Node _fleet;
    private static int _vehicle = 5;   // BASTION-01, which starts with a fault
    private static string _problem = "Connecting…";
    private static double _next;
    private static bool _busy;
    private Vector2 _scroll;

    [MenuItem("RATHA/Live data")]
    public static void Open() => GetWindow<LiveWindow>("RATHA Live").minSize = new Vector2(300, 320);

    private void OnEnable() => EditorApplication.update += Poll;
    private void OnDisable() => EditorApplication.update -= Poll;

    /// <summary>The vehicle shown in the window, or null while the backend is not reachable.</summary>
    public static Node Selected => _fleet?["vehicles"][_vehicle];

    private async void Poll()
    {
        if (_busy || EditorApplication.timeSinceStartup < _next) return;
        _busy = true;
        try { _fleet = await Backend.Get("/api/fleet"); _problem = null; }
        catch (Exception) { _fleet = null; _problem = $"No backend at {Backend.Url}. Start it with: npm run backend"; }
        _next = EditorApplication.timeSinceStartup + 1;
        _busy = false;
        Repaint();
    }

    private async void Command(string action, string json)
    {
        try { await Backend.Post($"/api/vehicles/{Selected["id"].Str}/{action}", json); _next = 0; }
        catch (Exception e) { Debug.LogWarning("RATHA: " + e.Message); }
    }

    private void OnGUI()
    {
        if (_problem != null) { EditorGUILayout.HelpBox(_problem, MessageType.Info); return; }
        var all = _fleet["vehicles"].Items;
        EditorGUILayout.LabelField($"C# backend at {Backend.Url}", EditorStyles.miniLabel);
        EditorGUILayout.LabelField("Fleet readiness", Ui.Pct(_fleet["readiness"].Num), EditorStyles.boldLabel);
        _vehicle = EditorGUILayout.Popup("Vehicle", _vehicle, all.Select(x => $"{x["name"].Str}  ({x["status"].Str})").ToArray());
        var v = all[_vehicle];
        EditorGUILayout.LabelField("Status", Ui.StatusText(v["status"].Str));
        EditorGUILayout.LabelField("AI diagnosis", $"{Kb.Fault(v["top"].Str)["name"].Str} ({Ui.Pct(v["topProb"].Num)})");
        EditorGUILayout.LabelField("Remaining life", v["rul"].IsNull ? "no fault developing" : $"{v["rul"]["mean"].Num:0} h  (90%: {v["rul"]["lo"].Num:0} to {v["rul"]["hi"].Num:0})");

        _scroll = EditorGUILayout.BeginScrollView(_scroll);
        EditorGUILayout.LabelField("Component health", EditorStyles.boldLabel);
        foreach (var h in v["health"].Fields)
            EditorGUI.ProgressBar(EditorGUILayout.GetControlRect(), h.Value.F, $"{Kb.Component(h.Key)["name"].Str}   {Ui.Pct(h.Value.Num)}");
        EditorGUILayout.LabelField("Sensors", EditorStyles.boldLabel);
        foreach (var s in Kb.Root["sensors"].Items)
            EditorGUILayout.LabelField(s["name"].Str, $"{v["last"][s["id"].Str].Num.ToString("F" + s["dp"].Num)} {s["unit"].Str}");
        EditorGUILayout.EndScrollView();

        using (new EditorGUILayout.HorizontalScope())
        {
            if (GUILayout.Button("Plant coolant leak")) Command("inject", Node.Obj("fault", "COOL", "d", 0.6));
            if (GUILayout.Button("Repair all")) Command("repair", "{}");
        }
    }
}

/// <summary>Inspector for a vehicle part: what it is, and its live health while the Live window is open.</summary>
[CustomEditor(typeof(VehicleView.Piece))]
public sealed class PieceInspector : Editor
{
    public override void OnInspectorGUI()
    {
        var p = (VehicleView.Piece)target;
        EditorGUILayout.LabelField("Part", Kb.Root["partLabels"][p.Part].IsNull ? p.Part : Kb.PartName(p.Part), EditorStyles.boldLabel);
        if (p.Comp == "hull") return;
        var c = Kb.Component(p.Comp);
        EditorGUILayout.LabelField("Assembly", $"{c["name"].Str} ({c["code"].Str})");
        EditorGUILayout.LabelField(c["desc"].Str, EditorStyles.wordWrappedMiniLabel);
        var h = LiveWindow.Selected?["health"][p.Comp];
        if (h == null || h.IsNull) EditorGUILayout.HelpBox("Open RATHA > Live data for this assembly's live health.", MessageType.None);
        else EditorGUI.ProgressBar(EditorGUILayout.GetControlRect(), h.F, $"{LiveWindow.Selected["name"].Str}: health {Ui.Pct(h.Num)}");
    }

    public override bool RequiresConstantRepaint() => true;
}
