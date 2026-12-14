# Shared helpers for PulseBudget scripts (dot-sourced).

function Read-PbEnvFile {
    <# Reads backend/.env (KEY=VALUE lines) into a hashtable. Process
       environment variables with the same name take precedence. #>
    param([string]$Path)
    $map = @{}
    if (Test-Path $Path) {
        foreach ($line in Get-Content $Path) {
            $t = $line.Trim()
            if ($t -eq '' -or $t.StartsWith('#')) { continue }
            $idx = $t.IndexOf('=')
            if ($idx -le 0) { continue }
            $k = $t.Substring(0, $idx).Trim()
            $v = $t.Substring($idx + 1).Trim().Trim('"').Trim("'")
            $map[$k] = $v
        }
    }
    foreach ($k in @('PB_QNX_HOST', 'PB_QNX_PORT', 'PB_QNX_USER', 'PB_SSH_KEY_PATH', 'PB_SSH_KNOWN_HOSTS',
                     'PB_SSH_MAC_ALGS', 'PB_REMOTE_DIR', 'PB_HOST', 'PB_PORT')) {
        $val = [Environment]::GetEnvironmentVariable($k)
        if ($val) { $map[$k] = $val }
    }
    return $map
}

function Get-PbSshArgs {
    <# Common OpenSSH options: key auth, strict host-key checking, timeouts. #>
    param([hashtable]$Cfg, [switch]$ForScp)
    $a = @('-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10')
    if ($Cfg['PB_SSH_KNOWN_HOSTS']) { $a += @('-o', "UserKnownHostsFile=$($Cfg['PB_SSH_KNOWN_HOSTS'])") }
    if ($Cfg['PB_SSH_KEY_PATH']) { $a += @('-i', $Cfg['PB_SSH_KEY_PATH'], '-o', 'IdentitiesOnly=yes') }
    if ($Cfg['PB_SSH_MAC_ALGS']) {
        if ($Cfg['PB_SSH_MAC_ALGS'] -notmatch '^[a-z0-9@._,-]+$') { throw "Invalid PB_SSH_MAC_ALGS: $($Cfg['PB_SSH_MAC_ALGS'])" }
        $a += @('-o', "MACs=$($Cfg['PB_SSH_MAC_ALGS'])")
    }
    $port = '22'
    if ($Cfg['PB_QNX_PORT']) { $port = $Cfg['PB_QNX_PORT'] }
    if ($ForScp) { $a += @('-P', $port) } else { $a += @('-p', $port) }
    return $a
}

function Assert-PbRemotePath {
    param([string]$Path)
    if ($Path -notmatch '^/[A-Za-z0-9_./-]+$' -or $Path -match '(^|/)\.\.(/|$)' -or $Path.EndsWith('/')) {
        throw "Unsafe remote path: $Path"
    }
}
