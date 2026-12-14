<#
.SYNOPSIS
  Cross-compiles the PulseBudget native engine for QNX x86_64.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\build-native.ps1
  powershell -ExecutionPolicy Bypass -File scripts\build-native.ps1 -Clean -HostTests
#>
param(
    [switch]$Clean,
    [switch]$DynamicCxx,        # link libc++ dynamically (requires libc++.so.2 on the guest)
    [switch]$HostTests,         # also build and run portable unit tests with a host g++
    [switch]$ContractFixtures,  # regenerate backend JSON contract fixtures (host g++ + shim)
    [string]$QnxBase
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

. (Join-Path $PSScriptRoot 'qnx-env.ps1') -QnxBase $QnxBase

Push-Location (Join-Path $root 'native')
try {
    if ($Clean) {
        & make clean
        if ($LASTEXITCODE -ne 0) { throw "make clean failed" }
    }
    $static = '1'
    if ($DynamicCxx) { $static = '0' }
    & make "STATIC_CXX=$static"
    if ($LASTEXITCODE -ne 0) { throw "native build failed (exit $LASTEXITCODE)" }

    $bin = 'build/x86_64/pulsebudget_engine'
    Write-Host ""
    Write-Host "Built $bin"
    & ntox86_64-readelf -h $bin | Select-String -Pattern 'Class|Machine|Type'
    & ntox86_64-readelf -d $bin | Select-String -Pattern 'NEEDED'
    $hash = (Get-FileHash -Algorithm SHA256 $bin).Hash.ToLower()
    Write-Host "sha256: $hash"

    if ($HostTests) {
        & make host-test
        if ($LASTEXITCODE -ne 0) { throw "host unit tests failed" }
    }
    if ($ContractFixtures) {
        & make contract-fixtures
        if ($LASTEXITCODE -ne 0) { throw "contract fixture generation failed" }
    }
} finally {
    Pop-Location
}
Write-Host ""
Write-Host "NOTE: compilation only. Execution on QNX is verified separately (scripts\deploy-native.ps1)."
