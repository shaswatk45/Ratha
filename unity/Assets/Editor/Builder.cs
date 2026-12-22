using System.IO;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.UIElements;

/// <summary>
/// Creates the few assets that cannot be plain text files and builds the Windows app.
/// Menu: RATHA > Build Windows app. Command line: -executeMethod Builder.Build
/// </summary>
public static class Builder
{
    private const string Scene = "Assets/Main.unity", Panel = "Assets/Resources/Panel.asset", Output = "Build/RATHA.exe";

    [MenuItem("RATHA/Prepare project")]
    public static void Prepare()
    {
        PlayerSettings.companyName = "RATHA";
        PlayerSettings.productName = "RATHA";
        PlayerSettings.colorSpace = ColorSpace.Linear;
        PlayerSettings.fullScreenMode = FullScreenMode.Windowed;
        PlayerSettings.defaultScreenWidth = 1600;
        PlayerSettings.defaultScreenHeight = 900;
        PlayerSettings.resizableWindow = true;
        PlayerSettings.SetScriptingBackend(NamedBuildTarget.Standalone, ScriptingImplementation.Mono2x);   // no C++ compiler needed

        if (!File.Exists(Panel))
        {
            var p = ScriptableObject.CreateInstance<PanelSettings>();
            p.themeStyleSheet = AssetDatabase.LoadAssetAtPath<ThemeStyleSheet>("Assets/Resources/Theme.tss");
            p.scaleMode = PanelScaleMode.ScaleWithScreenSize;
            p.referenceResolution = new Vector2Int(1600, 900);
            p.screenMatchMode = PanelScreenMatchMode.MatchWidthOrHeight;
            p.match = 1;
            AssetDatabase.CreateAsset(p, Panel);
        }
        if (!File.Exists(Scene)) EditorSceneManager.SaveScene(EditorSceneManager.NewScene(NewSceneSetup.EmptyScene), Scene);   // App builds everything at start-up
        EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(Scene, true) };
        AssetDatabase.SaveAssets();
    }

    [MenuItem("RATHA/Build Windows app")]
    public static void Build()
    {
        Prepare();
        var report = BuildPipeline.BuildPlayer(new BuildPlayerOptions { scenes = new[] { Scene }, locationPathName = Output, target = BuildTarget.StandaloneWindows64 });
        Debug.Log($"RATHA build: {report.summary.result}, {report.summary.totalErrors} errors, {report.summary.totalSize / 1e6:0} MB");
        if (Application.isBatchMode) EditorApplication.Exit(report.summary.result == BuildResult.Succeeded ? 0 : 1);
    }
}
