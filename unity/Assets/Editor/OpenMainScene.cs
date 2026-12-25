using UnityEditor;
using UnityEditor.SceneManagement;

/// <summary>
/// Opens Assets/Main.unity when the project is opened with no scene loaded, so the editor starts ready to press Play.
/// The scene itself is empty on purpose: App.cs builds everything (vehicles, cameras, interface) when Play starts.
/// </summary>
[InitializeOnLoad]
public static class OpenMainScene
{
    static OpenMainScene()
    {
        EditorApplication.delayCall += () =>
        {
            if (EditorApplication.isPlayingOrWillChangePlaymode || UnityEngine.Application.isBatchMode) return;
            if (string.IsNullOrEmpty(EditorSceneManager.GetActiveScene().path) && System.IO.File.Exists("Assets/Main.unity"))
                EditorSceneManager.OpenScene("Assets/Main.unity");
        };
    }
}
