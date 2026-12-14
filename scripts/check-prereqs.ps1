<#
.SYNOPSIS
  Verifies PulseBudget prerequisites and reports blockers. Changes nothing.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\check-prereqs.ps1
#>
param([string]$QnxBase)
$root = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot '_common.ps1')

$results = New-Object System.Collections.ArrayList
function Add-Result([string]$Area, [string]$Status, [string]$Detail) {
    [void]$results.Add([pscustomobject]@{ Area = $Area; Status = $Status; Detail = $Detail })
}

# --- Python / backend --------------------------------------------------------
$venvPy = Join-Path $root 'backend\.venv\Scripts\python.exe'
$py = Get-Command python -ErrorAction SilentlyContinue
if ($py) {
    $pyVer = ((& python --version) 2>&1 | Out-String).Trim()
    if ($pyVer -match 'Python (\d+)\.(\d+)' -and ([int]$Matches[1] -gt 3 -or ([int]$Matches[1] -eq 3 -and [int]$Matches[2] -ge 11))) {
        Add-Result 'Python' 'PASS' "$pyVer (3.11+ required; tested with 3.11.0)"
    } else { Add-Result 'Python' 'FAIL' "$pyVer found; Python 3.11+ required (tested with 3.11.0)" }
} else { Add-Result 'Python' 'FAIL' 'python not on PATH (Python 3.11+ required)' }
if (Test-Path $venvPy) {
    $missing = & $venvPy -c "import importlib.util as u; m=[x for x in ('fastapi','uvicorn','pydantic','pydantic_settings','asyncssh','jinja2','pytest') if not u.find_spec(x)]; print(','.join(m))"
    if ($missing) { Add-Result 'Backend deps' 'FAIL' "missing: $missing (pip install -r backend\requirements-lock.txt)" }
    else { Add-Result 'Backend deps' 'PASS' 'backend\.venv has all requirements' }
} else { Add-Result 'Backend deps' 'WARN' 'backend\.venv not created (scripts\start-backend.ps1 creates it)' }

# --- Node.js / frontend ---------------------------------------------------------
$node = Get-Command node -ErrorAction SilentlyContinue
if ($node) {
    $nodeVer = ((& node --version) 2>&1 | Out-String).Trim()
    if ($nodeVer -match '^v(\d+)\.(\d+)' -and ([int]$Matches[1] -gt 22 -or ([int]$Matches[1] -eq 22 -and [int]$Matches[2] -ge 12))) {
        Add-Result 'Node.js' 'PASS' "$nodeVer (22.12+ required; tested with v26.13.0)"
    } else { Add-Result 'Node.js' 'FAIL' "$nodeVer found; Node.js 22.12+ required (tested with v26.13.0)" }
    if (Test-Path (Join-Path $root 'frontend\node_modules')) { Add-Result 'Frontend deps' 'PASS' 'frontend\node_modules present' }
    else { Add-Result 'Frontend deps' 'WARN' 'run npm ci in frontend\' }
} else { Add-Result 'Node.js' 'WARN' 'node not on PATH: needed only for the frontend (22.12+)' }

# --- QNX SDP -------------------------------------------------------------------
if (-not $QnxBase) {
    if ($env:QNX_BASE) { $QnxBase = $env:QNX_BASE } else { $QnxBase = Join-Path $env:USERPROFILE 'qnx800' }
}
$qcc = Join-Path $QnxBase 'host\win64\x86_64\usr\bin\qcc.exe'
if (Test-Path $qcc) { Add-Result 'QNX SDP' 'PASS' "qcc found under $QnxBase" }
else { Add-Result 'QNX SDP' 'FAIL' "qcc not found under $QnxBase (set QNX_BASE)" }
$engine = Join-Path $root 'native\build\x86_64\pulsebudget_engine'
if (Test-Path $engine) { Add-Result 'Native engine' 'PASS' "built: $engine" }
else { Add-Result 'Native engine' 'WARN' 'not built (scripts\build-native.ps1)' }
$mk = Join-Path $QnxBase 'host\common\bin\mkqnximage'
if (Test-Path $mk) { Add-Result 'mkqnximage' 'PASS' 'available for building a QNX VM image' }
else { Add-Result 'mkqnximage' 'WARN' 'not found' }

# --- Virtualisation ---------------------------------------------------------------
$qemu = Get-Command qemu-system-x86_64 -ErrorAction SilentlyContinue
if (-not $qemu -and (Test-Path 'C:\Program Files\qemu\qemu-system-x86_64.exe')) {
    $qemu = Get-Item 'C:\Program Files\qemu\qemu-system-x86_64.exe'
}
if ($qemu) { Add-Result 'QEMU' 'PASS' "found: $($qemu.Source)$($qemu.FullName)" }
else {
    # Not a blocker: the guest may run elsewhere (e.g. QEMU inside WSL2). Reachability is checked below.
    Add-Result 'QEMU (Windows)' 'INFO' 'not on the Windows PATH; fine if the guest runs elsewhere (e.g. QEMU in WSL2) and the SSH checks below pass'
}

# --- SSH ------------------------------------------------------------------------
$ssh = Get-Command ssh -ErrorAction SilentlyContinue
if ($ssh) { Add-Result 'OpenSSH client' 'PASS' $ssh.Source } else { Add-Result 'OpenSSH client' 'FAIL' 'ssh not found' }

$envFile = Join-Path $root 'backend\.env'
$cfg = Read-PbEnvFile $envFile
if (-not (Test-Path $envFile)) { Add-Result 'backend\.env' 'WARN' 'missing (copy backend\.env.example)' }
if (-not $cfg['PB_QNX_HOST'] -or -not $cfg['PB_QNX_USER']) {
    Add-Result 'QNX connection config' 'FAIL' 'PB_QNX_HOST / PB_QNX_USER not set'
} else {
    Add-Result 'QNX connection config' 'PASS' "$($cfg['PB_QNX_USER'])@$($cfg['PB_QNX_HOST']):$($cfg['PB_QNX_PORT'])"
    if ($cfg['PB_SSH_KEY_PATH']) {
        if (Test-Path $cfg['PB_SSH_KEY_PATH']) { Add-Result 'SSH key' 'PASS' $cfg['PB_SSH_KEY_PATH'] }
        else { Add-Result 'SSH key' 'FAIL' "not found: $($cfg['PB_SSH_KEY_PATH'])" }
    } else { Add-Result 'SSH key' 'WARN' 'PB_SSH_KEY_PATH not set (ssh-agent / default keys will be tried)' }
    $kh = $cfg['PB_SSH_KNOWN_HOSTS']
    if (-not $kh) { $kh = Join-Path $env:USERPROFILE '.ssh\known_hosts' }
    if (Test-Path $kh) { Add-Result 'known_hosts' 'PASS' $kh } else { Add-Result 'known_hosts' 'FAIL' "missing: $kh (scripts\trust-host-key.ps1)" }

    $port = 22
    if ($cfg['PB_QNX_PORT']) { $port = [int]$cfg['PB_QNX_PORT'] }
    $tcp = New-Object System.Net.Sockets.TcpClient
    try {
        $ar = $tcp.BeginConnect($cfg['PB_QNX_HOST'], $port, $null, $null)
        if ($ar.AsyncWaitHandle.WaitOne(3000) -and $tcp.Connected) {
            Add-Result 'TCP to guest' 'PASS' "port $port open"
            $sshArgs = Get-PbSshArgs $cfg
            $out = & ssh @sshArgs "$($cfg['PB_QNX_USER'])@$($cfg['PB_QNX_HOST'])" 'uname -a' 2>&1 | Out-String
            if ($LASTEXITCODE -eq 0) { Add-Result 'SSH login (strict host key)' 'PASS' $out.Trim() }
            else { Add-Result 'SSH login (strict host key)' 'FAIL' $out.Trim() }
        } else {
            Add-Result 'TCP to guest' 'FAIL' "cannot connect to $($cfg['PB_QNX_HOST']):$port (is the VM running with a port forward?)"
        }
    } catch {
        Add-Result 'TCP to guest' 'FAIL' $_.Exception.Message
    } finally { $tcp.Close() }
}

$results | Format-Table -AutoSize -Wrap
$fails = @($results | Where-Object { $_.Status -eq 'FAIL' })
if ($fails.Count -gt 0) {
    Write-Host "Blockers:" -ForegroundColor Red
    $fails | ForEach-Object { Write-Host " - $($_.Area): $($_.Detail)" }
    exit 1
}
Write-Host "No blockers found." -ForegroundColor Green
