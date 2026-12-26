# Starts RATHA for a demo: checks the tools, builds what is missing, opens the backend, its status page and the Unity app.
#   start.bat              normal start
#   start.bat -Present     the Unity app starts in presenter mode
#   start.bat -Check       only checks that this computer has what is needed
param([switch]$Present, [switch]$Check)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$release = 'https://github.com/shaswatk45/Ratha/releases/latest'
function Write-Step($text) { Write-Host "`n== $text" -ForegroundColor DarkYellow }
function Stop-WithHelp($text) { Write-Host "`n$text" -ForegroundColor Red; exit 1 }

Write-Step 'Checking tools'
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { Stop-WithHelp 'Node.js is missing. Install the LTS version from https://nodejs.org, then run start.bat again.' }
$nodeVersion = (node --version).TrimStart('v')
if ([int]$nodeVersion.Split('.')[0] -lt 20) { Stop-WithHelp "Node.js $nodeVersion is too old. Install version 20 or newer from https://nodejs.org." }
Write-Host "Node.js $nodeVersion"
$sdk = $null
if (Get-Command dotnet -ErrorAction SilentlyContinue) { $sdk = dotnet --list-sdks | Where-Object { [int]($_.Split('.')[0]) -eq 8 } | Select-Object -Last 1 }
if (-not $sdk) { $sdk = Get-ChildItem "$env:ProgramFiles\Unity\Hub\Editor\*\Editor\Data\DotNetSdk\dotnet.exe" -ErrorAction SilentlyContinue | Select-Object -Last 1 -ExpandProperty FullName }
if (-not $sdk) { Stop-WithHelp 'The .NET SDK is missing. Install version 8 from https://dotnet.microsoft.com/download/dotnet/8.0 (or Unity 6), then run start.bat again.' }
Write-Host ".NET SDK $sdk"

# the Unity app: built on this computer, or the download unzipped into the project folder; the newest one counts
$app = @("$env:USERPROFILE\RathaUnity\Build\RATHA.exe", "$PSScriptRoot\unity\Build\RATHA.exe", "$PSScriptRoot\RATHA-Unity-Windows\RATHA.exe", "$PSScriptRoot\RATHA.exe") | Where-Object { Test-Path $_ } |
    Sort-Object { (Get-Item $_).LastWriteTime } | Select-Object -Last 1
if ($app) { Write-Host "Unity app $app" } else { Write-Host "Unity app not found. Download RATHA-Unity-Windows.zip from $release and unzip it into $PSScriptRoot\RATHA-Unity-Windows (or run unity\build.ps1)." -ForegroundColor Yellow }
if ($Check) { exit 0 }

if (-not (Test-Path 'node_modules\vite')) {
    Write-Step 'Installing web packages (first run only)'
    npm install --no-fund --no-audit
    if ($LASTEXITCODE -ne 0) { Stop-WithHelp 'npm install failed. Check the internet connection and run start.bat again.' }
}
# rebuild the web app when its sources are newer, for example after git pull
$built = Get-Item 'dist\index.html' -ErrorAction SilentlyContinue
$newest = Get-ChildItem src, shared, public, index.html -Recurse -File | Sort-Object LastWriteTime | Select-Object -Last 1
if (-not $built -or $newest.LastWriteTime -gt $built.LastWriteTime) {
    Write-Step 'Building the web app'
    npm run build
    if ($LASTEXITCODE -ne 0) { Stop-WithHelp 'The web build failed, see the messages above.' }
}

$port = if ($env:PORT) { [int]$env:PORT } else { 5173 }
function Get-Status { try { Invoke-RestMethod "http://localhost:$port/api/info" -TimeoutSec 2 } catch { $null } }
if (Get-Status) { Write-Step "A backend is already running on port $port, using it" }
else {
    Write-Step 'Starting the C# backend in its own window (the first start builds it, about a minute)'
    Start-Process powershell -WorkingDirectory $PSScriptRoot -ArgumentList '-NoExit', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', "`$Host.UI.RawUI.WindowTitle = 'RATHA C# backend'; & '$PSScriptRoot\backend\run.ps1'"
    $deadline = (Get-Date).AddMinutes(5)
    while (-not (Get-Status)) {
        if ((Get-Date) -gt $deadline) { Stop-WithHelp 'The backend did not start within 5 minutes. Look at the "RATHA C# backend" window for the reason.' }
        Start-Sleep 1
    }
}
$info = Get-Status
Write-Host "Backend: $($info.backend)" -ForegroundColor Green

Write-Step 'Opening the status page and the Unity app'
Start-Process "http://localhost:$port/backend"
if ($app) {
    $options = @('-server', "http://localhost:$port")
    if ($Present) { $options += '-present' }
    Start-Process $app -ArgumentList $options
}
Write-Host "`nReady."
Write-Host "  Web app      http://localhost:$port"
Write-Host "  Status page  http://localhost:$port/backend"
if ($info.phoneUrl) { Write-Host "  Phone        $($info.phoneUrl)   (same Wi-Fi, accept the certificate warning once)" }
if ($info.phoneUrl) { Write-Host "  VR headset   $($info.phoneUrl)/vr   (QR code: http://localhost:$port/vr)" }
if ($info.phoneUrl) { Write-Host "  AR headset   $($info.phoneUrl)/ar   (front cover off; QR code: http://localhost:$port/ar)" }
Write-Host '  Presenter    press F5 in the Unity app, then Space for each scene'
Write-Host 'Keep the backend window open during the demo.'
