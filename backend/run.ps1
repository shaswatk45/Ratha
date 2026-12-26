# Starts the C# backend on http://localhost:5173 (status page: /backend). Needs the .NET 8 SDK; the one inside Unity 6 works too.
# -Test runs the parity test instead: the C# AI and simulator against the JavaScript reference.
param([switch]$Test)
$ErrorActionPreference = 'Stop'
$env:DOTNET_CLI_TELEMETRY_OPTOUT = 1
$env:DOTNET_NOLOGO = 1
$dotnet = $null
if (Get-Command dotnet -ErrorAction SilentlyContinue) {
    if (dotnet --list-sdks | Where-Object { [int]($_.Split('.')[0]) -eq 8 }) { $dotnet = 'dotnet' }
}
if (-not $dotnet) {
    $dotnet = Get-ChildItem "$env:ProgramFiles\Unity\Hub\Editor\*\Editor\Data\DotNetSdk\dotnet.exe" -ErrorAction SilentlyContinue |
        Select-Object -Last 1 -ExpandProperty FullName
}
if (-not $dotnet) { throw 'No .NET SDK found. Install .NET 8 from https://dotnet.microsoft.com/download or Unity 6.' }
if ($Test) {
    & $dotnet run --project "$PSScriptRoot\Ratha.Tests" -v q
    exit $LASTEXITCODE
}
if (-not (Test-Path "$PSScriptRoot\..\dist\index.html")) { Write-Warning 'Web app not built yet: run "npm install" and "npm run build" to serve it from here.' }
$port = if ($env:PORT) { [int]$env:PORT } else { 5173 }
if (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) { throw "Port $port is already in use: the backend (or the Node server) is probably running already. Open http://localhost:$port/backend" }
& $dotnet build "$PSScriptRoot\Ratha.Server" -c Release -v q -nr:false
if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
& $dotnet "$PSScriptRoot\Ratha.Server\bin\Release\net8.0\Ratha.Server.dll"
