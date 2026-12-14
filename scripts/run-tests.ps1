<#
.SYNOPSIS
  Runs the automated tests: backend pytest suite, the native engine's portable
  unit tests (host g++) and the frontend checks (typecheck, lint, Vitest).
  None of them requires a QNX target, and none counts as QNX verification.

.PARAMETER SkipFrontend
  Skip the frontend checks (for example on a machine without Node.js).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\run-tests.ps1
#>
param([switch]$SkipFrontend)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$venvPy = Join-Path $root 'backend\.venv\Scripts\python.exe'
if (-not (Test-Path $venvPy)) { throw "backend\.venv missing - run scripts\start-backend.ps1 once" }

Push-Location (Join-Path $root 'backend')
try {
    & $venvPy -m pytest
    $pyRc = $LASTEXITCODE
} finally { Pop-Location }

$gxx = Get-Command g++ -ErrorAction SilentlyContinue
$nativeRc = 0
if ($gxx) {
    Push-Location (Join-Path $root 'native')
    try {
        New-Item -ItemType Directory -Force build\host | Out-Null
        & g++ -std=gnu++17 -O1 -Wall -Wextra -Iinclude -o build\host\host_tests.exe tests\host_tests.cpp `
            src\config.cpp src\schedule.cpp src\stats.cpp src\json_writer.cpp
        if ($LASTEXITCODE -eq 0) { & .\build\host\host_tests.exe }
        $nativeRc = $LASTEXITCODE
    } finally { Pop-Location }
} else {
    Write-Warning "g++ not found: skipping native host unit tests"
}
$feRc = 0
if (-not $SkipFrontend) {
    $npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
    $frontend = Join-Path $root 'frontend'
    if (-not $npm) {
        Write-Warning "npm not found: skipping frontend checks (install Node.js, see README Prerequisites)"
    } elseif (-not (Test-Path (Join-Path $frontend 'node_modules'))) {
        Write-Warning "frontend\node_modules missing: run 'npm ci' in frontend\ first; skipping frontend checks"
    } else {
        Push-Location $frontend
        try {
            foreach ($script in 'typecheck', 'lint', 'test') {
                & npm.cmd run --silent $script
                if ($LASTEXITCODE -ne 0) { $feRc = $LASTEXITCODE; Write-Warning "frontend '$script' failed"; break }
            }
        } finally { Pop-Location }
    }
}
if ($pyRc -ne 0 -or $nativeRc -ne 0 -or $feRc -ne 0) { exit 1 }
Write-Host "All automated tests passed (no QNX execution involved)." -ForegroundColor Green
