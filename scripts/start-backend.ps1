<#
.SYNOPSIS
  Creates the backend virtual environment (first run) and starts the API on
  localhost.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\start-backend.ps1
  powershell -ExecutionPolicy Bypass -File scripts\start-backend.ps1 -Reload
#>
param(
    [switch]$Reload,
    [switch]$SkipInstall
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root 'backend'
. (Join-Path $PSScriptRoot '_common.ps1')

$venvPy = Join-Path $backend '.venv\Scripts\python.exe'
if (-not (Test-Path $venvPy)) {
    Write-Host "Creating virtual environment backend\.venv"
    & python -m venv (Join-Path $backend '.venv')
    if ($LASTEXITCODE -ne 0) { throw "venv creation failed" }
}
if (-not $SkipInstall) {
    # The lock file pins the exact package set this release was tested with.
    & $venvPy -m pip install -q -r (Join-Path $backend 'requirements-lock.txt')
    if ($LASTEXITCODE -ne 0) { throw "pip install failed" }
}

$cfg = Read-PbEnvFile (Join-Path $backend '.env')
$bindHost = '127.0.0.1'
if ($cfg['PB_HOST']) { $bindHost = $cfg['PB_HOST'] }
$port = '8000'
if ($cfg['PB_PORT']) { $port = $cfg['PB_PORT'] }
if ($bindHost -ne '127.0.0.1' -and $bindHost -ne 'localhost' -and $bindHost -ne '::1') {
    Write-Warning "PB_HOST=$bindHost exposes the API beyond this machine. The API has no authentication."
}

$uvArgs = @('-m', 'uvicorn', 'app.main:app', '--host', $bindHost, '--port', $port)
if ($Reload) { $uvArgs += '--reload' }
Write-Host "PulseBudget API: http://${bindHost}:$port  (docs: http://${bindHost}:$port/docs)"
Push-Location $backend
try { & $venvPy @uvArgs } finally { Pop-Location }
