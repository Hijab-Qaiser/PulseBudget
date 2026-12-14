<#
.SYNOPSIS
  Deploys the native engine to the QNX guest over SSH and verifies it runs.

.DESCRIPTION
  Reads connection settings from backend\.env (PB_QNX_HOST, PB_QNX_PORT,
  PB_QNX_USER, PB_SSH_KEY_PATH, PB_SSH_KNOWN_HOSTS, PB_REMOTE_DIR).
  Uses key authentication with StrictHostKeyChecking=yes: the guest's host
  key must already be in known_hosts (see scripts\trust-host-key.ps1).

  After upload it runs `pulsebudget_engine --version`, `--print-env`, and
  (unless -NoSmokeRun) a 1-second, 1000 pulses/s experiment on the guest.
  The smoke run is a real QNX measurement; its JSON is saved under
  data\smoke\ for inspection and is not published anywhere.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\deploy-native.ps1
#>
param(
    [switch]$NoSmokeRun
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot '_common.ps1')

$cfg = Read-PbEnvFile (Join-Path $root 'backend\.env')
foreach ($k in @('PB_QNX_HOST', 'PB_QNX_USER')) {
    if (-not $cfg[$k]) { throw "$k is not set (backend\.env or environment)" }
}
$remoteDir = '/tmp/pulsebudget'
if ($cfg['PB_REMOTE_DIR']) { $remoteDir = $cfg['PB_REMOTE_DIR'] }
Assert-PbRemotePath $remoteDir
$remoteBin = "$remoteDir/pulsebudget_engine"
$target = "$($cfg['PB_QNX_USER'])@$($cfg['PB_QNX_HOST'])"
$local = Join-Path $root 'native\build\x86_64\pulsebudget_engine'
if (-not (Test-Path $local)) { throw "Engine not built: $local (run scripts\build-native.ps1)" }

$sshArgs = Get-PbSshArgs $cfg
$scpArgs = Get-PbSshArgs $cfg -ForScp

function Invoke-Remote([string]$cmd) {
    & ssh @sshArgs $target $cmd
    if ($LASTEXITCODE -ne 0) { throw "remote command failed (exit $LASTEXITCODE): $cmd" }
}

Write-Host "==> Checking connectivity to $target"
Invoke-Remote 'uname -a'

Write-Host "==> Creating $remoteDir"
Invoke-Remote "mkdir -p $remoteDir && chmod 700 $remoteDir"

Write-Host "==> Uploading engine"
& scp @scpArgs $local "${target}:$remoteBin.upload"
if ($LASTEXITCODE -ne 0) { throw "scp failed (exit $LASTEXITCODE). If scp is unavailable on the guest, use POST /api/qnx/deploy (SFTP / stream fallback)." }
$hash = (Get-FileHash -Algorithm SHA256 $local).Hash.ToLower()
Invoke-Remote "chmod 755 $remoteBin.upload && mv -f $remoteBin.upload $remoteBin && echo $hash > $remoteBin.sha256"

Write-Host "==> Verifying the engine runs on the guest"
Invoke-Remote "$remoteBin --version"
Invoke-Remote "$remoteBin --print-env"

if (-not $NoSmokeRun) {
    Write-Host "==> Smoke run: 1000 pulses/s for 1 s (real QNX measurement)"
    $outDir = Join-Path $root 'data\smoke'
    New-Item -ItemType Directory -Force $outDir | Out-Null
    $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
    $outFile = Join-Path $outDir "smoke-$stamp.json"
    $cmd = "$remoteBin --run-id smoke_$stamp --rate 1000 --duration-ms 1000 --sample-limit 100 --progress-ms 0"
    $json = & ssh @sshArgs $target $cmd
    $rc = $LASTEXITCODE
    $json | Out-File -Encoding utf8 $outFile
    if ($rc -ne 0) { throw "smoke run failed (exit $rc); output saved to $outFile" }
    $doc = Get-Content -Raw $outFile | ConvertFrom-Json
    Write-Host ("    status={0} attempted={1} sent_ok={2} received={3} p50={4}ns p99={5}ns" -f `
        $doc.status, $doc.counts.attempted, $doc.counts.sent_ok, $doc.counts.received, `
        $doc.latency_ns.p50, $doc.latency_ns.p99)
    Write-Host "    saved: $outFile"
}
Write-Host "Done."
