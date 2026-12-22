# Makes C:\Users\<you>\RathaUnity, a Unity project folder whose sources are links to this one.
# Unity's Library cache must not sit in OneDrive: syncing thousands of changing files is slow and can corrupt it.
$work = Join-Path $env:USERPROFILE 'RathaUnity'
New-Item -ItemType Directory -Force $work | Out-Null
foreach ($d in 'Assets', 'Packages', 'ProjectSettings') {
    $link = Join-Path $work $d
    if (-not (Test-Path $link)) { New-Item -ItemType Junction -Path $link -Target (Join-Path $PSScriptRoot $d) | Out-Null }
}
Write-Output $work
