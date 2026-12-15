<div align="center">

# PulseBudget

**Pulse-delivery benchmarking and analysis for QNX**

Measure how reliably and how quickly QNX pulses are delivered under controlled load,<br>
and turn every run into evidence that can be compared, reviewed and acted on.

<br>

![QNX SDP 8.0](https://img.shields.io/badge/QNX_SDP-8.0-2b3137?style=flat-square)
![Verified on QNX 8.0.0](https://img.shields.io/badge/verified_on-QNX_8.0.0_x86__64-2b3137?style=flat-square)
![C++17](https://img.shields.io/badge/engine-C%2B%2B17-2b3137?style=flat-square)
![FastAPI](https://img.shields.io/badge/backend-FastAPI-2b3137?style=flat-square)
![React 19](https://img.shields.io/badge/frontend-React_19-2b3137?style=flat-square)
[![License: MIT](https://img.shields.io/badge/license-MIT-2b3137?style=flat-square)](LICENSE)

[Overview](#overview) · [Capabilities](#capabilities) · [Interface](#interface) · [Sample results](#sample-results) · [Architecture](#architecture) · [Getting started](#getting-started) · [Project status](#project-status) · [Team](#team)

</div>

<br>

<p align="center">
  <img src="docs/media/hero.gif" alt="The PulseBudget Command Centre: P99 latency against its deadline, delivery, the latency chart per experiment with a run being selected, recent experiments and the verified QNX link" width="100%">
</p>

<p align="center">
  <b><a href="https://uzainahmed-pulsebudget.hf.space">Live demo</a></b> · a QNX 8.0 guest, the backend and the dashboard in one container.<br>
  <sub>The guest CPU is emulated on that host, so its latencies are higher and noisier than on virtualised hardware. It sleeps when idle; the first visit takes a few minutes to wake and measure a baseline set.</sub>
</p>

> [!NOTE]
> Results describe the tested environment only. Measurements taken in a QEMU virtual machine are
> environment-specific and do not establish real-time guarantees on physical hardware. PulseBudget does not
> certify any configuration as safe or production-ready.

## Overview

Pulses are QNX's lightweight, non-blocking notification mechanism, used by drivers, timers and services to signal
events without a full message exchange. In a system that depends on them, three questions are critical: how many
pulses arrive, how quickly, and how that changes under load. The answers depend on rate, burst shape, priorities,
receiver workload and pool sizing, and are difficult to observe from outside the target.

PulseBudget answers those questions with measurements taken on the target itself. A native C++ engine drives a
bounded workload through a private QNX channel (`ChannelCreate` / `ChannelCreatePulsePool`, `ConnectAttach`,
`MsgSendPulse`, `MsgReceivePulse`, `TimerTimeout`) and timestamps every pulse on the guest's monotonic clock. A
FastAPI service runs the engine over SSH, stores each result, and analyses it with a deterministic rule-based advisor.
A web interface covers the full workflow, from configuration to comparison and export.

## Capabilities

| Capability | Description |
|---|---|
| **Native measurement engine** | C++17, cross-compiled with QNX SDP 8.0. Constant, burst and ramp schedules with exact per-pulse target times; send and receive timestamps on `CLOCK_MONOTONIC`; optional private pulse pools with an explicit exhaustion event. |
| **Bounded execution** | Hard limits on rate, duration and pulse count, preallocated storage, an outstanding-pulse cap, an `EAGAIN` abort and a watchdog. Cancellation sends `SIGTERM` and keeps the partial result. |
| **Remote orchestration** | SSH with host-key verification, checksum-based deployment, one experiment at a time, and progress streamed to the browser over Server-Sent Events. |
| **Pulse budget sweep** | One action runs real experiments at rising rates (1k to 100k pulses/s) and stops at the first that drops a pulse, rejects a send or lets P99 cross the deadline. The highest passing rate is the pulse budget shown on the Command Centre; every step is a stored run. |
| **Analytics** | Latency histogram with percentile markers, percentile and deadline analysis, per-interval latency, delivery accounting and side-by-side comparison of runs. |
| **Smart Advisor** | Thirteen deterministic, versioned rules. Every recommendation states its evidence, reasoning and limitations, and follow-up experiments are proposed by bisecting between the highest passing and lowest failing rates of comparable runs. |
| **Experiment Vault and reporting** | Searchable, filterable history with comparison and deletion; exports as a standalone HTML report, JSON, or CSV (summary, per-interval and per-pulse samples). |
| **Data provenance** | Every result carries a `data_source`. Real measurements are `qnx_native_engine`; an optional synthetic preview for offline UI work is disabled by default and labelled wherever it appears. |

## Interface

<table>
  <tr>
    <td width="50%"><img src="docs/media/command-centre.png" alt="Command Centre: QNX connection status, quick actions, KPI tiles for experiments, average and P99 latency, send failures and deadline violations, and the performance overview" width="100%"></td>
    <td width="50%"><img src="docs/media/experiment-lab.png" alt="Experiment Lab: scenario presets with the robotics preset selected, and the run panel with the Real QNX execution target" width="100%"></td>
  </tr>
  <tr>
    <td><b>Command Centre</b><br><sub>Environment health, key indicators and recent activity.</sub></td>
    <td><b>Experiment Lab</b><br><sub>Scenario presets, configuration, schedule preview and execution.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/media/analytics.png" alt="Intelligence and Analytics for a real QNX run: P50 48.4 µs, P95 79.8 µs, P99 123 µs, max 2.73 ms, throughput 2,000 p/s, delivery 100%, a latency histogram with percentile and deadline markers, and a pulse delivery breakdown" width="100%"></td>
    <td width="50%"><img src="docs/media/vault.png" alt="Experiment Vault: totals for completed, cancelled and failed runs, filters, and a table of stored real QNX experiments with load, P50 and P99 latency, delivery ratio and source" width="100%"></td>
  </tr>
  <tr>
    <td><b>Intelligence &amp; Analytics</b><br><sub>Latency distribution, percentiles, deadlines and comparisons.</sub></td>
    <td><b>Experiment Vault</b><br><sub>Every stored run: search, filter, compare and export.</sub></td>
  </tr>
</table>

### Running an experiment

<table>
  <tr>
    <td width="55%" align="center"><img src="docs/media/scenario-presets.gif" alt="Selecting scenario presets: the configuration and the stress pattern preview update for constant, burst, ramp and private-pool workloads" width="100%"></td>
    <td width="45%" align="center"><img src="docs/media/live-run.gif" alt="A real experiment on the QNX guest: the run starts, progress and cumulative sent and received pulses stream live, and the run completes with 10,000 of 10,000 pulses delivered" width="100%"></td>
  </tr>
  <tr>
    <td><b>Configure</b><br><sub>Presets populate every parameter; the schedule preview shows the exact load before anything runs.</sub></td>
    <td><b>Execute</b><br><sub>A recorded run on the QNX guest, streamed live from the engine.</sub></td>
  </tr>
</table>

## Sample results

The following run was recorded on **QNX 8.0.0 x86_64** (official Quick Start image under QEMU/KVM in WSL2,
4 vCPUs, 1 ms clock period) on 13 December 2026, using the *Robotics control notifications* preset.

<table>
  <tr>
    <td width="46%" valign="top">

**Configuration**

| Parameter | Value |
|---|---|
| Pattern | Constant, 2,000 pulses/s |
| Duration | 5 s |
| Pulse priority | 30 |
| Receiver work | 10 µs per pulse |
| Deadline | 500 µs |
| Pacing | `spin` |

**Measurements**

| Metric | Value |
|---|---|
| Delivered | 10,000 / 10,000 (100%) |
| P50 latency | 48.4 µs |
| P90 latency | 70.5 µs |
| P99 latency | 123 µs |
| P99.9 latency | 459 µs |
| Maximum | 2.73 ms |
| Deadline misses | 8 (0.08%) |
| Peak outstanding | 6 |

</td>
    <td width="54%" valign="top"><img src="docs/media/result.png" alt="Result panel for the run: P99 123 µs, throughput 2,000 p/s, 8 deadline misses, 100% delivered, latency percentile strip, pulse outcomes, pulse accounting, and Smart Advisor findings with the observed operating range" width="100%"></td>
  </tr>
</table>

The advisor reported the deadline misses at low severity and recommended a follow-up at approximately
4,000 pulses/s, repeated three times to quantify run-to-run variability. The maximum latency reflects host
scheduling in the virtualised environment as much as QNX itself; these figures should not be generalised beyond
the environment in which they were measured.

## Architecture

```
┌──────────────────────────────────────────────────────────────────────────────────────┐
│  Web interface              React 19 · TypeScript · Vite              frontend/      │
│  Command Centre · Experiment Lab · Intelligence & Analytics · Experiment Vault       │
└──────────────────────────────────────────┬───────────────────────────────────────────┘
                                           │  REST (JSON) · Server-Sent Events
┌──────────────────────────────────────────▼───────────────────────────────────────────┐
│  Backend service            FastAPI · Pydantic · asyncssh             backend/       │
│  runner · metrics · Smart Advisor (rules v1.0.0) · comparison · reports · storage    │
└──────────────────────────────────────────┬───────────────────────────────────────────┘
                                           │  SSH, host-key verified
                                           │  checksum deploy · execute · SIGTERM
┌──────────────────────────────────────────▼───────────────────────────────────────────┐
│  QNX target                 pulsebudget_engine · C++17 · q++          native/        │
│                                                                                      │
│    sender thread ──── MsgSendPulse(coid, priority, code, seq) ────┐                  │
│                                                                   ▼                  │
│                    private channel (ChannelCreate / ChannelCreatePulsePool)          │
│                                                                   │                  │
│    receiver thread ◄── TimerTimeout + MsgReceivePulse ────────────┘                  │
│    main thread: progress (JSONL on stderr) · watchdog · signal handling              │
│                                                                                      │
│    result: pulsebudget.engine.result, schema version 1 (JSON on stdout)              │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

**Key design decisions**

- **Unique pulse values.** Each pulse carries its sequence number, so kernel pulse compression (which merges
  pulses with identical priority, code and value) cannot combine them. Duplicates and gaps are counted explicitly.
- **No reliance on the SIGKILL default.** With a private pool, the engine always installs a custom exhaustion event
  (`SIGEV_SEM` on an anonymous named semaphore) and refuses to create the pool if that is not possible.
- **Lock-free measurement path.** Per-pulse arrays have a single writer and are read only after `pthread_join()`;
  live counters are atomic, and the signal handler only sets a lock-free flag.
- **Deterministic schedules.** Every pulse has an exact target time, so pacing lateness is measured rather than
  inferred.
- **Checksum-based deployment.** The engine is uploaded only when its checksum differs from the copy on the target.

Engine internals, metric definitions and the result schema are documented in [docs/ENGINE.md](docs/ENGINE.md).

## Getting started

### Prerequisites

- Windows with PowerShell
- Python 3.11 or newer (release candidate tested with **Python 3.11.0**; `backend/.python-version`)
- Node.js 22.12 or newer (tested with **Node.js v26.13.0, npm 12.2.3**; `frontend/.nvmrc`, `engines` in
  `frontend/package.json`)
- QNX Software Development Platform 8.0 with `q++` (licensed separately and never committed)
- An x86_64 QNX target reachable over SSH, for example under QEMU
- Optional: a host `g++` (for example MinGW-w64) for the engine's portable unit tests

### Installation

Reproducible install. These commands use exact versions: `backend/requirements-lock.txt` and
`frontend/package-lock.json`.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\check-prereqs.ps1     # report blockers; changes nothing
python -m venv backend\.venv
backend\.venv\Scripts\python -m pip install -r backend\requirements-lock.txt
copy backend\.env.example backend\.env                                  # set PB_QNX_* and the SSH key
powershell -ExecutionPolicy Bypass -File scripts\build-native.ps1      # cross-compile the engine (needs the SDP)
powershell -ExecutionPolicy Bypass -File scripts\start-backend.ps1     # API and docs at http://127.0.0.1:8000/docs
powershell -ExecutionPolicy Bypass -File scripts\deploy-native.ps1     # deploy to the QNX target
cd frontend; npm ci; npm run dev                                       # UI at http://127.0.0.1:5173
powershell -ExecutionPolicy Bypass -File scripts\run-tests.ps1         # backend, native host and frontend tests
```

`backend/requirements.txt` (runtime) and `requirements-dev.txt` (adds the test tools) hold compatible version
ranges; the lock file pins the tested set. See [docs/SETUP.md](docs/SETUP.md) for each step.

For interface development without a target, set `PB_ENABLE_SYNTHETIC_PREVIEW=true` and start experiments with
`"execution_mode": "synthetic_preview"`. Such results are simulated, labelled `data_source: "synthetic"`, and are
never presented as QNX measurements.

### Scripts

| Script | Purpose |
|---|---|
| `scripts\check-prereqs.ps1` | Verify prerequisites and report blockers without making changes |
| `scripts\qnx-env.ps1` | Activate the QNX SDP 8.0 environment in the current session |
| `scripts\build-native.ps1` | Cross-compile the engine for QNX x86_64 |
| `scripts\deploy-native.ps1` | Deploy the engine to the target over SSH and verify that it runs |
| `scripts\trust-host-key.ps1` | Add the target's SSH host key to `known_hosts` after verification |
| `scripts\start-qemu.ps1` | Start a `mkqnximage` image under QEMU with SSH forwarded to `127.0.0.1:2222` |
| `scripts\start-backend.ps1` | Create the backend virtual environment on first run and start the API |
| `scripts\run-tests.ps1` | Run the backend tests, the engine's portable unit tests and the frontend checks (typecheck, lint, Vitest) |

### Documentation

| Document | Contents |
|---|---|
| [docs/SETUP.md](docs/SETUP.md) | Installation, native build, configuration, QEMU and SSH setup, troubleshooting |
| [docs/API.md](docs/API.md) | REST and Server-Sent Events contract, with examples |
| [docs/ENGINE.md](docs/ENGINE.md) | Engine design, QNX API usage, metric definitions, result schema and limitations |
| [docs/ADVISOR.md](docs/ADVISOR.md) | Advisor rules, thresholds and the definition of comparable runs |
| [docs/EXPERIMENTS.md](docs/EXPERIMENTS.md) | Reproducible experiment procedure and scenario presets |
| [frontend/README.md](frontend/README.md) | Web interface setup, configuration, tests and data-labelling rules |

## Deployment

`deploy/space/` runs the whole project in one container: QEMU boots a QNX guest, the backend serves the API and the
built frontend on one port, and a baseline set of real runs is measured at startup. See
[`deploy/space/README.md`](deploy/space/README.md).

## Project status

| Item | Status |
|---|---|
| Native engine compiles with QNX SDP 8.0 `q++` (x86_64, `-Wall -Wextra`, no warnings) | verified |
| Native portable unit tests (config, schedule, statistics, JSON) | verified on the host (62 checks) |
| Real `engine.cpp` against a host shim of the QNX calls (JSON contract) | verified on the host; **not QNX behaviour**. The shim models the private-pool `EAGAIN` observed on QNX. Its fixtures are labelled `host_shim_test_fixture`, and the backend refuses to store them as measurements |
| Backend pytest suite | verified: 117 tests (see `scripts\run-tests.ps1`) |
| Engine execution on a QNX guest | **verified 2026-12-13** on QNX 8.0.0 x86_64 (official Quick Start image, QEMU/KVM in WSL2, 4 vCPUs): `deploy-native.ps1` smoke run 1000/1000 pulses delivered |
| SSH deployment/execution against a real guest | **verified 2026-12-13**: backend `status`, `info`, `deploy` (checksum up to date), a real experiment over SSE, metrics/advisor/report exports, and cancellation (SIGTERM, partial result kept, no leftover process) |
| Private pulse pool on QNX, ramp/burst at high rates, `MsgSendPulse` return value on pool exhaustion | **verified 2026-12-13** on the same guest. 52 bounded runs up to 100,000 p/s and 60 s. A full private pool makes `MsgSendPulse()` return `-1`/`EAGAIN` (first failure at sequence = pool size). An overload run ended by the engine's `max_outstanding_limit` safety stop is classified `safety_stopped`. Single runs in one QEMU guest |
| Frontend (Command Centre, Experiment Lab, Intelligence & Analytics, Experiment Vault) | typecheck, lint, 50 Vitest tests and production build pass. Rendered in headless Microsoft Edge at 1920, 1440, 1024, 820 and 390 px (device emulation) against the live backend and real QNX guest, with no horizontal overflow. 18 scripted interaction checks were driven through the Chrome DevTools Protocol, covering filters, drawer focus, replay, `POST /api/compare`, report downloads and delete confirmation. Two of them were 4 s real-QNX runs started, cancelled and deleted through the UI. Not yet tested by hand or in other browsers |

### Known limitations

- QEMU timing reflects host scheduling and emulation and cannot predict behaviour on physical hardware.
- `sleep` pacing is limited by the QNX clock period; check `pacing.lateness_ns` and the achieved send rate.
- Outstanding pulses are an application-level observation, not kernel queue occupancy.
- On private-pool exhaustion `MsgSendPulse()` fails with `EAGAIN` (verified on QNX 8.0); count rejected pulses from
  `send_errors`. Exhaustion notifications are rate-limited by `rearm_threshold` and do not count them.
- Only one experiment runs at a time. The backend has no authentication and binds to localhost by default.
- The QNX SDK, licences and VM images are proprietary and must not be committed or redistributed; `.gitignore`
  excludes them. Built engine binaries statically link the SDK's libc++ by default, so do not publish them. Build
  from source with your own SDP licence.
- Global (kernel) pulse pool exhaustion was deliberately not tested, because it would exhaust a resource the whole
  guest depends on. Priorities above 63, runs longer than 60 s and physical hardware are also untested.

## Development

### Repository layout

```
PulseBudget/
├── native/          C++17 engine, QNX Makefile, host unit tests and QNX call shim
├── backend/         FastAPI application, services, pytest suite
├── frontend/        React 19 web interface
├── scripts/         PowerShell automation: environment, build, deploy, QEMU, backend, tests
├── tools/readme/    README media capture and GIF encoding
├── docs/            Setup, API, engine, advisor and experiment documentation; README media
└── data/            Local experiment storage (git-ignored)
```

### README media

All screenshots and animations in `docs/media/` are captured from the running application against the real
backend, using headless Microsoft Edge or Chrome over the DevTools protocol. Encoding requires Python with Pillow
and ffmpeg (on `PATH`, or via `pip install imageio-ffmpeg`).

```powershell
node tools\readme\capture.mjs          # screenshots and interface animations; does not start an experiment
node tools\readme\capture.mjs live     # additionally records one real 5 s experiment on the QNX target
python tools\readme\encode.py          # encode the recorded frames into docs\media
```

## Acknowledgements and license

PulseBudget is an independent project developed for the QNX Global Hackathon 2026. It is not affiliated with,
sponsored or endorsed by BlackBerry Limited or QNX Software Systems. QNX is a trademark of BlackBerry Limited.
The QNX SDP, licences and VM images are proprietary and are not part of this repository.

Built with [FastAPI](https://fastapi.tiangolo.com/), [Pydantic](https://docs.pydantic.dev/),
[asyncssh](https://asyncssh.readthedocs.io/), [Jinja](https://jinja.palletsprojects.com/),
[React](https://react.dev/), [Vite](https://vite.dev/), [Tailwind CSS](https://tailwindcss.com/),
[Recharts](https://recharts.org/), [Motion](https://motion.dev/) and [Lucide](https://lucide.dev/). Typefaces:
Inter, Plus Jakarta Sans and JetBrains Mono, served through [Fontsource](https://fontsource.org/) under the SIL Open
Font License.

PulseBudget is released under the [MIT License](LICENSE). Dependency licences are listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Team

<div align="center">

**Hijab Qaiser**<br>
<sub>Systems and full-stack engineering · native engine, backend service and web interface</sub>

<br>

Built for the **QNX Global Hackathon 2026**<br>
<sub>for real-time engineers, embedded developers and QNX system integrators<br>
who need measured evidence, not assumptions, about pulse delivery.</sub>

<br>

<img src="docs/assets/pulse.svg" alt="" width="100%">

</div>
