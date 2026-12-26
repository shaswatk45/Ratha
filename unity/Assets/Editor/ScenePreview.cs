using Ratha;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;

/// <summary>
/// Shows the command base (or one vehicle in parts) in the Scene view, the Game view and the Hierarchy without pressing Play.
/// The app builds its scene from code, so Main.unity is empty; these preview objects are only for looking around: they are
/// never saved and are removed before Play starts.
/// Menu: RATHA > Preview.
/// </summary>
[InitializeOnLoad]
public static class ScenePreview
{
    private const string Name = "RATHA preview (not saved)", Pref = "ratha.preview.shown", Base = "BASE";

    static ScenePreview()
    {
        EditorApplication.playModeStateChanged += s =>
        {
            if (s == PlayModeStateChange.ExitingEditMode) Clear();
            if (s == PlayModeStateChange.EnteredEditMode) Show();
        };
        // the preview's sky belongs to no file, so it must not end up in the scene
        EditorSceneManager.sceneSaving += (_, _) => { _sky = RenderSettings.skybox; PlainSky(); };
        EditorSceneManager.sceneSaved += _ => { if (_sky && GameObject.Find(Name)) RenderSettings.skybox = _sky; _sky = null; };
        EditorApplication.update += Look;
    }

    private static double _next = EditorApplication.timeSinceStartup + 1;
    private static bool _failed, _shown;
    private static Material _sky;

    /// <summary>The preview, also when somebody has switched it off with its checkbox.</summary>
    private static GameObject[] Roots() => System.Array.FindAll(Resources.FindObjectsOfTypeAll<GameObject>(), g => g.name == Name && !g.transform.parent);

    /// <summary>
    /// Once a second: shows the preview if it should be there and is not. Opening a scene removes everything that is not saved, also the
    /// scene Unity restores at start-up, and the editor's delayed calls are not always made then; its update always is.
    /// After scripts were compiled the preview is made anew, because its vehicles have forgotten their moving parts.
    /// </summary>
    private static void Look()
    {
        if (EditorApplication.timeSinceStartup < _next) return;
        _next = EditorApplication.timeSinceStartup + 1;
        if (_failed || Application.isBatchMode || EditorApplication.isCompiling || EditorApplication.isUpdating || BuildPipeline.isBuildingPlayer
            || EditorApplication.isPlayingOrWillChangePlaymode || Type == "" || _shown && (GameObject.Find(Name) || Roots().Length > 0)) return;
        bool first = !EditorPrefs.HasKey(Pref);
        if (first) EditorPrefs.SetString(Pref, Base);
        _failed = true;   // an error is reported once, not every second
        Show();
        _failed = false;
        if (first) Frame();
    }

    private static string Type { get => EditorPrefs.GetString(Pref, Base); set { EditorPrefs.SetString(Pref, value); Show(); Frame(); } }

    [MenuItem("RATHA/Preview/Command base", priority = 0)] private static void Whole() => Type = Base;
    [MenuItem("RATHA/Preview/ATLAS 8x8 carrier")] private static void Atlas() => Type = "APC";
    [MenuItem("RATHA/Preview/BASTION tank")] private static void Bastion() => Type = "MBT";
    [MenuItem("RATHA/Preview/MULE truck")] private static void Mule() => Type = "TRK";
    [MenuItem("RATHA/Preview/Hide")] private static void Hide() { EditorPrefs.SetString(Pref, ""); Clear(); }

    private static void Clear()
    {
        PlainSky();
        bool any = false;
        foreach (var old in Roots())
        {
            any |= old.GetComponentInChildren<Machine>(true);
            // shapes that are in no file stay in memory until somebody destroys them
            foreach (var f in old.GetComponentsInChildren<MeshFilter>(true)) if (f.sharedMesh && f.sharedMesh.hideFlags == HideFlags.DontSave) Object.DestroyImmediate(f.sharedMesh);
            foreach (var r in old.GetComponentsInChildren<Renderer>(true)) if (r.sharedMaterial && r.sharedMaterial.hideFlags == HideFlags.DontSave) Object.DestroyImmediate(r.sharedMaterial);
            Object.DestroyImmediate(old);
        }
        if (any) BaseModels.Forget();
    }

    private static void PlainSky()
    {
        var sky = RenderSettings.skybox;
        if (sky && sky.shader.name == "Ratha/BaseSky") RenderSettings.skybox = AssetDatabase.GetBuiltinExtraResource<Material>("Default-Skybox.mat");
    }

    /// <summary>The whole base as it looks when the app starts. Every vehicle can be moved with the sliders of its Machine component.</summary>
    private static GameObject ShowBase()
    {
        var root = new GameObject(Name);
        var world = new BaseWorld(root.transform, Sun(root));
        new BaseLife(world, new BaseFx(root.transform, false));
        world.Begin();
        var eye = new Vector3(2, 1.75f, 27);
        for (int i = 0; i < 40; i++) world.Tick(0.25f, eye);   // lets the light settle

        // the Game view shows what the visitor sees first; the Scene view takes the film look from this camera
        var camera = new GameObject("Visitor's view") { tag = "MainCamera" }.AddComponent<Camera>();
        camera.transform.SetParent(root.transform);
        camera.transform.SetPositionAndRotation(BaseWorld.Place(eye), Quaternion.LookRotation(BaseWorld.Place(new Vector3(-8, 0.5f, -10)) - BaseWorld.Place(eye)));
        camera.nearClipPlane = 0.1f; camera.farClipPlane = 1500; camera.fieldOfView = 62; camera.allowHDR = true;
        camera.gameObject.AddComponent<BaseLook>();
        return Unsaved(root);
    }

    private static Light Sun(GameObject root)
    {
        var sun = new GameObject("Sun").AddComponent<Light>();
        sun.transform.SetParent(root.transform);
        sun.type = LightType.Directional; sun.intensity = 1.05f; sun.shadows = LightShadows.Soft;
        sun.transform.rotation = Quaternion.Euler(48, -35, 0);
        return sun;
    }

    private static GameObject Unsaved(GameObject root)
    {
        foreach (var t in root.GetComponentsInChildren<Transform>(true)) t.gameObject.hideFlags = HideFlags.DontSave;
        return root;
    }

    public static GameObject Show()
    {
        _shown = true;
        Clear();
        if (Type == "") return null;
        if (Type == Base) return ShowBase();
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
        Sun(root);
        return Unsaved(root);
    }

    private static void Frame()
    {
        if (!SceneView.lastActiveSceneView) return;
        if (Type == Base) SceneView.lastActiveSceneView.LookAt(BaseWorld.Place(new Vector3(0, 2, 5)), Quaternion.Euler(12, 160, 0), 22);
        else SceneView.lastActiveSceneView.LookAt(new Vector3(0, 1.2f, 0), Quaternion.Euler(20, 215, 0), 6);
    }
}
