# Builds the Windows app without opening the Unity editor window (needs far less memory).
# Close the project in Unity first. Output: C:\Users\<you>\RathaUnity\Build\RATHA.exe
# Optional: -Unity "D:\Unity\6000.x\Editor\Unity.exe" if Unity Hub installed the editor somewhere else.
param([string]$Unity)
$ErrorActionPreference = 'Stop'
$work = & "$PSScriptRoot\setup.ps1"
$version = (Get-Content "$PSScriptRoot\ProjectSettings\ProjectVersion.txt" -TotalCount 1).Split(' ')[1]
if (-not $Unity) {
    # the exact version the project was made with, otherwise the newest Unity 6 that Unity Hub installed
    $editors = @(Get-ChildItem "$env:ProgramFiles\Unity\Hub\Editor\6000.*\Editor\Unity.exe" -ErrorAction SilentlyContinue)
    $exact = $editors | Where-Object { $_.FullName -like "*\$version\*" }
    $Unity = if ($exact) { $exact.FullName } else { ($editors | Sort-Object { [version]($_.Directory.Parent.Name -replace '[a-z].*$', '') } | Select-Object -Last 1).FullName }
}
if (-not $Unity -or -not (Test-Path $Unity)) { throw "Unity 6 not found. Install Unity $version (or any 6000.x) with Windows Build Support from Unity Hub, or pass -Unity <path to Unity.exe>." }
Write-Output "Using $Unity"
$log = Join-Path $work 'build.log'
$p = Start-Process $Unity -PassThru -ArgumentList '-batchmode', '-nographics', '-projectPath', "`"$work`"", '-executeMethod', 'Builder.Build', '-logFile', "`"$log`""
$null = $p.Handle   # keeps the exit code readable
$p.WaitForExit()   # not -Wait: that also waits for Unity's background helpers
Get-Content $log | Select-String 'error CS|Shader error|RATHA build:' | Select-Object -Unique
if ($p.ExitCode -ne 0) { throw "Build failed, see $log" }
Write-Output "Built $work\Build\RATHA.exe"
