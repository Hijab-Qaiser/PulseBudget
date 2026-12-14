# Setup: build, configure, connect

Target environment: Windows, Python 3.11+, Node.js 22.12+, QNX SDP 8.0, an x86_64 QNX guest under QEMU, SSH.
The release candidate was tested with Python 3.11.0, Node.js v26.13.0 and npm 12.2.3 on Windows 11.
All commands are PowerShell, run from the repository root.

## 1. Backend

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements-lock.txt   # exact tested versions
copy .env.example .env      # then edit .env
cd ..
powershell -ExecutionPolicy Bypass -File scripts\start-backend.ps1
```
Dependency files:
* `requirements.txt`: runtime version ranges.
* `requirements-dev.txt`: adds pytest and httpx.
* `requirements-lock.txt`: the exact tested set. `start-backend.ps1` installs it unless `-SkipInstall` is given.

To check the pinned set for known vulnerabilities, run pip-audit from a throwaway environment, so it is not added to
the project venv:
```powershell
python -m venv $env:TEMP\pb-audit; & $env:TEMP\pb-audit\Scripts\python -m pip install pip-audit
& $env:TEMP\pb-audit\Scripts\pip-audit -r backend\requirements-lock.txt --no-deps --disable-pip
```
The API listens on `http://127.0.0.1:8000`, and interactive OpenAPI docs are at `/docs`.
Binding beyond localhost requires `PB_HOST`; the script warns because the API has no authentication.

## 1b. Frontend

```powershell
cd frontend
npm ci              # exact versions from package-lock.json (Node.js 22.12+, see .nvmrc)
npm run dev         # http://127.0.0.1:5173, proxies /api to the backend on 8000
npm run build       # production bundle in frontend\dist; `npm run preview` serves it on 4173
cd ..
```
See [frontend/README.md](../frontend/README.md) for configuration (`VITE_BACKEND_URL`, `VITE_API_BASE_URL`).

## 2. Native engine

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-native.ps1            # cross-compile
powershell -ExecutionPolicy Bypass -File scripts\build-native.ps1 -HostTests # + portable unit tests (host g++)
```
* The QNX environment is taken from `qnxsdp-env.bat`. Its location comes from `-QnxBase`, then `%QNX_BASE%`,
  then `%USERPROFILE%\qnx800`. To activate it in your own shell, run `. .\scripts\qnx-env.ps1`.
* Output: `native\build\x86_64\pulsebudget_engine`, an ELF64 x86-64 PIE that uses `/usr/lib/ldqnx-64.so.2`.
* libc++ is linked statically by default, so the guest only needs `libc.so.6`, `libm.so.3` and `libgcc_s.so.1`.
  `-DynamicCxx` links it dynamically instead, which requires `libc++.so.2` on the guest.
* Manual equivalent: `cd native; make` (inside an activated QNX environment).

## 3. QNX virtual machine (QEMU)

### 3a. Verified setup: official Quick Start image under QEMU in WSL2

Verified on 2026-12-13 on the development PC:

* QNX SDP 8.0 **Quick Start** QEMU image (QNX 8.0.0, x86_64, 4 vCPUs) running under QEMU with KVM inside Ubuntu
  on WSL2. Its SSH port is reachable from Windows at `127.0.0.1:2222`.
* Login user `qnxuser` with key authentication (`C:\Users\<you>\.ssh\pulsebudget_qnx`). The guest host keys were
  added to `~\.ssh\known_hosts` beforehand; verification stays on in every tool.
* **MAC quirk:** Windows OpenSSH (9.5p2) fails on this link with `Corrupted MAC on input` unless it uses
  `hmac-sha2-512`. Set `PB_SSH_MAC_ALGS=hmac-sha2-512` in `backend\.env`. The scripts then pass
  `-o MACs=hmac-sha2-512` and the backend passes `mac_algs` to asyncssh. Git for Windows' OpenSSH 10.x worked
  with or without the option.
* `/tmp` on the guest is a symlink to `/data/var/tmp`. The default `PB_REMOTE_DIR=/tmp/pulsebudget` works for
  `qnxuser`.
* The guest has no `sha256sum`. Deployment writes a `.sha256` sidecar with the locally computed digest; the
  transfer itself is integrity-protected by SSH.
* The guest reports `uname -m` = `x86pc` (`pidin info`: `CPU:X86_64`), a 1 ms clock period, and
  `clock_getres(CLOCK_MONOTONIC)` = 1 ms. `clock_gettime` still returns finer-grained values (measured overhead
  about 20 ns), but `sleep` pacing is quantised to the 1 ms tick.

QEMU is managed outside this repository; PulseBudget only needs the forwarded SSH port.

### 3b. Alternative: build an image with mkqnximage (unverified)

> The steps below are **unverified**. They are based on the `mkqnximage` scripts shipped with SDP 8.0 and assume
> QEMU for Windows.

1. Install QEMU for Windows and make sure `qemu-system-x86_64` is on `PATH`.
2. Create an SSH key for the guest:
   ```powershell
   ssh-keygen -t ed25519 -f $env:USERPROFILE\.ssh\pulsebudget_qnx
   ```
3. Build an image **outside the repository** (VM images and SDK files must never be committed or redistributed):
   ```powershell
   . .\scripts\qnx-env.ps1
   mkdir $env:USERPROFILE\qnx-vms\pulsebudget; cd $env:USERPROFILE\qnx-vms\pulsebudget
   mkqnximage --type=qemu --arch=x86_64 --sshd-pregen=yes --ssh-ident=$env:USERPROFILE\.ssh\pulsebudget_qnx.pub --build
   ```
   * `--ssh-ident` authorises your key for **root** login. This is acceptable for a private local VM.
   * `--sshd-pregen=yes` generates the guest host keys on your PC and writes them to `local\ssh-ident`.
     This lets you pin the host key without trusting it on first use.
4. Start the VM. `mkqnximage`'s own runner has no networking on Windows hosts, so use:
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\start-qemu.ps1 -VmDir $env:USERPROFILE\qnx-vms\pulsebudget -Cpus 2
   ```
   This forwards `127.0.0.1:2222` to guest port 22 (QEMU user networking, virtio-net).
   `-Accel whpx` uses the Windows Hypervisor Platform if it is enabled.

## 4. Connect

1. Trust the host key, verified:
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\trust-host-key.ps1 -IdentFile $env:USERPROFILE\qnx-vms\pulsebudget\local\ssh-ident -Port 2222
   ```
   If you have no ident file, read the fingerprint on the guest console with
   `ssh-keygen -lf /var/ssh/ssh_host_ed25519_key`, then pass it as `-ExpectedFingerprint SHA256:...`.
2. Configure `backend\.env`:
   ```
   PB_QNX_HOST=127.0.0.1
   PB_QNX_PORT=2222
   PB_QNX_USER=qnxuser
   PB_SSH_KEY_PATH=C:/Users/<you>/.ssh/pulsebudget_qnx
   ```
3. Verify:
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\check-prereqs.ps1
   powershell -ExecutionPolicy Bypass -File scripts\deploy-native.ps1     # upload, --version, --print-env, 1 s smoke run
   ```
   Or use the API: `GET /api/qnx/status`, `POST /api/qnx/deploy`, `GET /api/qnx/info`.

Security notes: authentication is key-based only, and host keys are always verified
(`StrictHostKeyChecking=yes` in the scripts; asyncssh `known_hosts` in the backend). Credentials live only in
`backend\.env`, which is git-ignored.

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `PB_HOST` / `PB_PORT` | `127.0.0.1` / `8000` | API bind address |
| `PB_CORS_ORIGINS` | `["http://localhost:5173","http://127.0.0.1:5173"]` | allowed browser origins |
| `PB_DATA_DIR` | `<repo>/data` | experiment storage |
| `PB_QNX_HOST`, `PB_QNX_PORT`, `PB_QNX_USER` | unset, `22`, unset | guest SSH endpoint |
| `PB_SSH_KEY_PATH` | unset | private key (ssh-agent is used if unset) |
| `PB_SSH_KEY_PASSPHRASE` | unset | prefer ssh-agent |
| `PB_SSH_KNOWN_HOSTS` | `~/.ssh/known_hosts` | verified host keys |
| `PB_SSH_MAC_ALGS` | unset (library defaults) | comma-separated MAC preference, e.g. `hmac-sha2-512` (see 3a) |
| `PB_SSH_CONNECT_TIMEOUT_S` / `PB_SSH_COMMAND_TIMEOUT_S` | `10` / `30` | SSH timeouts |
| `PB_REMOTE_DIR` | `/tmp/pulsebudget` | engine location on the guest |
| `PB_LOCAL_ENGINE_PATH` | `<repo>/native/build/x86_64/pulsebudget_engine` | binary to deploy |
| `PB_AUTO_DEPLOY` | `true` | upload before each run if the checksum differs |
| `PB_EXECUTION_MARGIN_S` | `30` | run timeout = duration + drain + margin |
| `PB_CANCEL_GRACE_S` | `5` | wait after SIGTERM before SIGKILL |
| `PB_MAX_RATE`, `PB_MAX_DURATION_MS`, `PB_MAX_TOTAL_PULSES`, `PB_MAX_PULSE_PRIORITY`, `PB_MAX_THREAD_PRIORITY` | `100000`, `60000`, `2000000`, `63`, `63` | workload limits |
| `PB_ENABLE_SYNTHETIC_PREVIEW` | `false` | allow `execution_mode: synthetic_preview` |
| `PB_SYNTHETIC_TIME_SCALE` | `0.25` | synthetic preview runs take this fraction of the configured duration |

## Tests

```powershell
powershell -ExecutionPolicy Bypass -File scripts\run-tests.ps1            # add -SkipFrontend without Node.js
```
This runs three groups of checks:
* the backend pytest suite;
* the native portable unit tests (needs a host g++);
* the frontend `typecheck`, `lint` and `test` (Vitest) scripts (needs `npm ci` first).

None needs a QNX target, and none counts as verification of QNX execution: that requires `deploy-native.ps1`
against a running guest. Run `npm run build` in `frontend` to check the production bundle.

`make contract-fixtures` (in `native/`, requires a host g++) recompiles the **real** `engine.cpp` against a
host-only shim of the QNX calls (`native/tests/qnx_shim`). It regenerates the JSON fixtures used to check that the
backend ingests the engine's exact output format. The shim is a test harness; its timings mean nothing. A full
private pool in the shim returns `EAGAIN`, as observed on real QNX 8.0. The fixtures are labelled
`data_source: host_shim_test_fixture` and are refused by the backend's QNX executor.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `GET /api/qnx/status` → `not_configured` | Set `PB_QNX_HOST` and `PB_QNX_USER` in `backend\.env`, then restart the backend. |
| `connection_refused` / `timeout` / `unreachable` | The VM is not running, the port forward is missing, or the wrong port is set. Check `scripts\start-qemu.ps1` output and confirm `sshd` is running on the guest. |
| `Corrupted MAC on input` / `message authentication code incorrect` | Set `PB_SSH_MAC_ALGS=hmac-sha2-512` (see 3a). |
| `host_key_not_verified` | The guest key is not in known_hosts, or it changed after the image was rebuilt. Re-run `trust-host-key.ps1`. Never disable verification. |
| `auth_failed` | The public key is not authorised for that user on the guest, or the user is wrong. `--ssh-ident` authorises **root** only. |
| `engine_not_built` | Run `scripts\build-native.ps1`. |
| `engine_not_runnable` after deploy | Wrong architecture or missing guest libraries. Rebuild with the default static libc++, and check `ldd` / the guest's `/usr/lib`. |
| `sftp_unavailable` warning | The guest has no SFTP subsystem; the backend falls back to streaming over SSH. |
| Experiment `failed` with `engine_error` and stage `ChannelCreatePulsePool` / `sem_open` | The guest refused the pool or the notification semaphore. Try a smaller `pool_size`. The engine will not create a pool without an exhaustion event. |
| Warning `thread priority ... refused` | The guest user may not use that priority; run without explicit thread priorities or adjust abilities on the guest. |
| `send_rate` well below target with `pacing: sleep` | Clock-period-limited pacing. Use `pacing: spin`, or treat the achieved rate as the load. |
| `experiment_active` (409) | Only one experiment may run. Wait for it, or `POST /api/tests/{id}/cancel`. |
| Experiment shows `failed` / `interrupted` | The backend restarted while it was running. The remote engine may have finished, but its result was not collected. |
| `make` cannot find `qcc` | Activate the environment: `. .\scripts\qnx-env.ps1`. |
