using Ratha;
using UnityEditor;
using UnityEngine;

/// <summary>
/// Shows a vehicle in the Scene view and the Hierarchy without pressing Play. The app builds its scene from code, so
/// Main.unity is empty; these preview objects are only for looking around: they are never saved and are removed before Play starts.
/// Menu: RATHA > Preview.
/// </summary>
[InitializeOnLoad]
public static class ScenePreview
{
    private const string Name = "RATHA preview (not saved)", Pref = "ratha.preview";

    static ScenePreview()
    {
        EditorApplication.playModeStateChanged += s =>
        {
            if (s == PlayModeStateChange.ExitingEditMode) Clear();
            if (s == PlayModeStateChange.EnteredEditMode) Show();
        };
        EditorApplication.delayCall += () => { if (!Application.isBatchMode && !EditorApplication.isPlayingOrWillChangePlaymode) Show(); };
    }

    private static string Type { get => EditorPrefs.GetString(Pref, "MBT"); set { EditorPrefs.SetString(Pref, value); Show(); Frame(); } }

    [MenuItem("RATHA/Preview/ATLAS 8x8 carrier")] private static void Atlas() => Type = "APC";
    [MenuItem("RATHA/Preview/BASTION tank")] private static void Bastion() => Type = "MBT";
    [MenuItem("RATHA/Preview/MULE truck")] private static void Mule() => Type = "TRK";
    [MenuItem("RATHA/Preview/Hide")] private static void Hide() { EditorPrefs.SetString(Pref, ""); Clear(); }

    private static void Clear()
    {
        var old = GameObject.Find(Name);
        if (old) Object.DestroyImmediate(old);
    }

    public static GameObject Show()
    {
        Clear();
        if (Type == "") return null;
        var root = new GameObject(Name);
        Scenery.Ground(root.transform, 14, 34);
        var vehicle = VehicleView.Create(Type, root.transform);
        vehicle.name = Type == "APC" ? "ATLAS 8x8 carrier" : Type == "MBT" ? "BASTION tank" : "MULE truck";
        // one folder per assembly, so the Hierarchy reads like a parts catalogue
        foreach (var piece in vehicle.GetComponentsInChildren<VehicleView.Piece>())
        {
            var label = piece.Comp == "hull" ? "Hull" : Kb.Component(piece.Comp)["name"].Str;
            var folder = vehicle.transform.Find(label);
            if (!folder) { folder = new GameObject(label).transform; folder.SetParent(vehicle.transform, false); }
            piece.transform.SetParent(folder, false);
        }
        var sun = new GameObject("Sun").AddComponent<Light>();
        sun.transform.SetParent(root.transform);
        sun.type = LightType.Directional; sun.intensity = 1.05f; sun.shadows = LightShadows.Soft;
        sun.transform.rotation = Quaternion.Euler(48, -35, 0);
        foreach (var t in root.GetComponentsInChildren<Transform>(true)) t.gameObject.hideFlags = HideFlags.DontSave;
        return root;
    }

    private static void Frame()
    {
        if (SceneView.lastActiveSceneView) SceneView.lastActiveSceneView.LookAt(new Vector3(0, 1.2f, 0), Quaternion.Euler(20, 215, 0), 6);
    }
}
