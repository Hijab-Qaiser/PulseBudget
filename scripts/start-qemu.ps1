<#
.SYNOPSIS
  Starts a QNX x86_64 image built by mkqnximage under QEMU on Windows, with
  user-mode networking and an SSH port forward (host 127.0.0.1:2222 -> guest 22).

.DESCRIPTION
  UNVERIFIED on this machine: QEMU was not installed when PulseBudget was set up.
  mkqnximage's own QEMU runner does not support networking on Windows hosts,
  which is why this script builds the QEMU command itself, mirroring the disk
  and kernel arguments mkqnximage uses (output\disk-qemu.vmdk, output\ifs.bin).

  Build the image first, in a directory OUTSIDE the repository (VM images must
  never be committed or redistributed):

    . .\scripts\qnx-env.ps1
    mkdir $env:USERPROFILE\qnx-vms\pulsebudget; cd $env:USERPROFILE\qnx-vms\pulsebudget
    mkqnximage --type=qemu --arch=x86_64 --sshd-pregen=yes --ssh-ident=$env:USERPROFILE\.ssh\pulsebudget_qnx.pub --build

.EXAMPLE
  scripts\start-qemu.ps1 -VmDir $env:USERPROFILE\qnx-vms\pulsebudget -Cpus 2 -MemoryMB 1024
#>
param(
    [string]$VmDir = (Join-Path $env:USERPROFILE 'qnx-vms\pulsebudget'),
    [int]$Cpus = 2,
    [int]$MemoryMB = 1024,
    [int]$SshPort = 2222,
    [ValidateSet('tcg', 'whpx')]
    [string]$Accel = 'tcg',
    [switch]$Headless
)
$ErrorActionPreference = 'Stop'
$qemu = Get-Command qemu-system-x86_64 -ErrorAction SilentlyContinue
if (-not $qemu -and (Test-Path 'C:\Program Files\qemu\qemu-system-x86_64.exe')) {
    $qemuPath = 'C:\Program Files\qemu\qemu-system-x86_64.exe'
} elseif ($qemu) {
    $qemuPath = $qemu.Source
} else {
    throw "qemu-system-x86_64 not found. Install QEMU for Windows and add it to PATH."
}
$disk = Join-Path $VmDir 'output\disk-qemu.vmdk'
$ifs = Join-Path $VmDir 'output\ifs.bin'
foreach ($f in @($disk, $ifs)) {
    if (-not (Test-Path $f)) { throw "Missing $f - build the image with mkqnximage first (see script help)." }
}

$qargs = @(
    '-smp', "$Cpus", '-m', "$MemoryMB", '-accel', $Accel,
    '-drive', "file=$disk,if=ide,id=drv0",
    '-netdev', "user,id=net0,hostfwd=tcp:127.0.0.1:$SshPort-:22",
    '-device', 'virtio-net-pci,netdev=net0',
    '-object', 'rng-builtin,id=rng0', '-device', 'virtio-rng-pci,rng=rng0',
    '-kernel', $ifs
)
if ($Headless) { $qargs += @('-nographic', '-serial', 'mon:stdio') } else { $qargs += @('-serial', 'mon:stdio') }

Write-Host "Starting QEMU ($Accel, $Cpus vCPU, $MemoryMB MB). SSH forward: 127.0.0.1:$SshPort -> guest:22"
Write-Host "Measurements in this VM are environment-specific and are not physical-hardware real-time guarantees."
& $qemuPath @qargs
