<#
.SYNOPSIS
  Adds the QNX guest's SSH host key to a known_hosts file - only after it has
  been verified. Host-key verification is never disabled.

.DESCRIPTION
  Two verified paths:

  1. -IdentFile <vm-dir>\local\ssh-ident
     mkqnximage --sshd-pregen=yes generates the guest host keys on THIS PC and
     writes their public halves to local\ssh-ident. Those entries are copied,
     bound to [host]:port. No network trust-on-first-use is involved.

  2. -ExpectedFingerprint SHA256:xxxx
     Scans the key over the network (ssh-keyscan) and adds it only if its
     fingerprint equals the one you read on the guest console with
     `ssh-keygen -lf /var/ssh/ssh_host_ed25519_key`.

.EXAMPLE
  scripts\trust-host-key.ps1 -IdentFile $env:USERPROFILE\qnx-vms\pulsebudget\local\ssh-ident -Port 2222
  scripts\trust-host-key.ps1 -ExpectedFingerprint SHA256:abc... -Port 2222
#>
param(
    [string]$HostName = '127.0.0.1',
    [int]$Port = 2222,
    [string]$KnownHostsFile = (Join-Path $env:USERPROFILE '.ssh\known_hosts'),
    [string]$IdentFile,
    [string]$ExpectedFingerprint
)
$ErrorActionPreference = 'Stop'
if (-not $IdentFile -and -not $ExpectedFingerprint) {
    throw "Provide -IdentFile (from mkqnximage) or -ExpectedFingerprint (read on the guest console)."
}
$hostPattern = $HostName
if ($Port -ne 22) { $hostPattern = "[$HostName]:$Port" }
$dir = Split-Path -Parent $KnownHostsFile
if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force $dir | Out-Null }

$entries = @()
if ($IdentFile) {
    if (-not (Test-Path $IdentFile)) { throw "ident file not found: $IdentFile" }
    foreach ($line in Get-Content $IdentFile) {
        $t = $line.Trim()
        if ($t -eq '' -or $t.StartsWith('#')) { continue }
        $parts = $t -split '\s+'
        if ($parts.Count -lt 3) { continue }
        $entries += "$hostPattern $($parts[1]) $($parts[2])"
    }
} else {
    $scan = & ssh-keyscan -p $Port -t ed25519,rsa $HostName 2>$null
    if (-not $scan) { throw "ssh-keyscan returned no keys from ${HostName}:$Port" }
    foreach ($line in $scan) {
        if ($line.StartsWith('#')) { continue }
        $tmp = New-TemporaryFile
        Set-Content -Path $tmp -Value $line -Encoding ascii
        $fp = (& ssh-keygen -lf $tmp) -split '\s+'
        Remove-Item $tmp
        if ($fp[1] -eq $ExpectedFingerprint) {
            $parts = $line -split '\s+'
            $entries += "$hostPattern $($parts[1]) $($parts[2])"
        } else {
            Write-Host "Skipping key with fingerprint $($fp[1]) (does not match)"
        }
    }
}
if ($entries.Count -eq 0) { throw "No verified host key to add. Nothing changed." }
Add-Content -Path $KnownHostsFile -Value $entries -Encoding ascii
Write-Host "Added $($entries.Count) verified host key(s) for $hostPattern to $KnownHostsFile"
