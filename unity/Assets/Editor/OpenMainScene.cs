using UnityEditor;
using UnityEditor.SceneManagement;

/// <summary>
/// Opens Assets/Main.unity when the project is opened with no scene loaded, so the editor starts ready to press Play.
/// The scene itself is empty on purpose: App.cs builds everything (vehicles, cameras, interface) when Play starts.
/// </summary>
[InitializeOnLoad]
public static class OpenMainScene
{
    static OpenMainScene() => EditorApplication.update += Open;

    private static void Open()
    {
        if (EditorApplication.isCompiling || EditorApplication.isUpdating) return;
        EditorApplication.update -= Open;
        if (EditorApplication.isPlayingOrWillChangePlaymode || UnityEngine.Application.isBatchMode) return;
        var scene = EditorSceneManager.GetActiveScene();
        if (string.IsNullOrEmpty(scene.path) && !scene.isDirty && System.IO.File.Exists("Assets/Main.unity")) EditorSceneManager.OpenScene("Assets/Main.unity");
    }
}
