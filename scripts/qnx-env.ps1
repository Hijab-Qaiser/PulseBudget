<#
.SYNOPSIS
  Activates the QNX SDP 8.0 environment in the current PowerShell session.

.DESCRIPTION
  Dot-source this script:   . .\scripts\qnx-env.ps1
  It runs the official qnxsdp-env.bat in cmd.exe and imports the resulting
  environment (QNX_HOST, QNX_TARGET, PATH, MAKEFLAGS, ...), so the behaviour
  matches the SDK's own script exactly.

  The SDP location is taken from -QnxBase, then $env:QNX_BASE, then
  $env:USERPROFILE\qnx800.
#>
param(
    [string]$QnxBase
)

if (-not $QnxBase) {
    if ($env:QNX_BASE -and (Test-Path (Join-Path $env:QNX_BASE 'qnxsdp-env.bat'))) {
        $QnxBase = $env:QNX_BASE
    } else {
        $QnxBase = Join-Path $env:USERPROFILE 'qnx800'
    }
}
$envBat = Join-Path $QnxBase 'qnxsdp-env.bat'
if (-not (Test-Path $envBat)) {
    throw "QNX SDP not found: $envBat does not exist. Pass -QnxBase or set QNX_BASE."
}

$lines = & cmd.exe /c "call `"$envBat`" >nul 2>&1 && set"
if ($LASTEXITCODE -ne 0) { throw "qnxsdp-env.bat failed (exit $LASTEXITCODE)" }
foreach ($line in $lines) {
    $idx = $line.IndexOf('=')
    if ($idx -gt 0) {
        $name = $line.Substring(0, $idx)
        $value = $line.Substring($idx + 1)
        Set-Item -Path "Env:$name" -Value $value
    }
}

$qcc = Get-Command qcc -ErrorAction SilentlyContinue
if (-not $qcc) { throw "qcc not found on PATH after activating the QNX environment" }
Write-Host "QNX environment active: QNX_HOST=$env:QNX_HOST"
Write-Host "                        QNX_TARGET=$env:QNX_TARGET"
