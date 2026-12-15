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

[Overview](#overview) · [Capabilities](#capabilities) · [Interface](#interface) · [Evidence](#evidence-from-real-qnx-runs) · [Sample results](#sample-results) · [Architecture](#architecture) · [Getting started](#getting-started) · [Project status](#project-status) · [Team](#team)

</div>

<br>

<p align="center">
  <img src="docs/media/hero.gif" alt="The PulseBudget Command Centre on a real QNX guest: P99 latency against its deadline, delivery and failure readings, the latency chart per experiment with a run being picked, the recent experiments list and the verified QNX link" width="100%">
</p>

<p align="center">
  <b>52-run validation campaign on QNX 8.0</b> · up to <b>100,000 pulses/s</b> and <b>60 s</b> per run ·
  every latency measured <b>on the guest</b> · every result labelled <b>Real QNX</b> or <b>Synthetic</b>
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
| **Vault and reporting** | Searchable, filterable history with comparison and deletion; exports as a standalone HTML report, JSON, or CSV (summary, per-interval and per-pulse samples). |
| **Data provenance** | Every result carries a `data_source`. Real measurements are `qnx_native_engine`; an optional synthetic preview for offline UI work is disabled by default and labelled wherever it appears. |

## Interface

<table>
  <tr>
    <td width="50%"><img src="docs/media/command-centre.png" alt="Command Centre: QNX connected with the real-QNX run count, P99 latency of the latest completed run with a bar showing its share of the deadline, delivered of accepted, the pulse budget from the latest sweep, pulse send failures and deadline violations, above the latency chart, pulse delivery breakdown, recent experiments and the QNX link panel" width="100%"></td>
    <td width="50%"><img src="docs/media/experiment-lab.png" alt="Experiment Lab: the configuration panel with seven scenario presets, experiment name and load profile, beside the schedule preview, with the Real QNX execution target and Start experiment in the header" width="100%"></td>
  </tr>
  <tr>
    <td><b>Command Centre</b><br><sub>Environment health, key indicators and recent activity.</sub></td>
    <td><b>Experiment Lab</b><br><sub>Scenario presets, configuration, schedule preview and execution.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/media/analytics.png" alt="Analytics for a real QNX run with a slow receiver: a strip of readings for P99, P50, P95 and maximum latency, send rate, delivered of accepted and deadline miss rate, the latency histogram with percentile and deadline markers, and the pulse delivery breakdown" width="100%"></td>
    <td width="50%"><img src="docs/media/vault.png" alt="Vault: search, status, pattern, source, date and sort controls, counts of experiments by status, and a table of real QNX runs with load, P50 and P99 latency, delivered of accepted and end-to-end delivery" width="100%"></td>
  </tr>
  <tr>
    <td><b>Analytics</b><br><sub>Latency distribution, percentiles, deadlines and comparisons.</sub></td>
    <td><b>Vault</b><br><sub>Every stored run: search, filter, compare and export.</sub></td>
  </tr>
</table>

### Running an experiment

<table>
  <tr>
    <td width="55%" align="center"><img src="docs/media/scenario-presets.gif" alt="Configuring a run in the Experiment Lab: the run is named, the load profile is switched to Burst and the pulse rate set to 8,000 pulses/s, and the schedule preview updates" width="100%"></td>
    <td width="45%" align="center"><img src="docs/media/live-run.gif" alt="A real experiment on the QNX guest, a burst profile at 8,000 pulses/s for 2 s: Start experiment is pressed, progress and the attempted, sent OK and received counts stream live, and the result appears with 16,000 of 16,000 pulses received" width="100%"></td>
  </tr>
  <tr>
    <td><b>Configure</b><br><sub>Presets populate every parameter; the schedule preview shows the exact load before anything runs.</sub></td>
    <td><b>Execute</b><br><sub>A real run on the QNX guest (15 December 2026), streamed live from the engine: 16,000 of 16,000 pulses received.</sub></td>
  </tr>
</table>

### Analysing and comparing

<table>
  <tr>
    <td width="50%" align="center"><img src="docs/media/analytics-compare.gif" alt="Analytics for the priority 1 run: the pointer moves across the latency histogram, opens the comparison workspace, selects the priority 30 and priority 63 runs, and the backend comparison shows the chart and the metric deltas" width="100%"></td>
    <td width="50%" align="center"><img src="docs/media/vault-replay.gif" alt="Vault: searching for pool narrows the list, the private-pool run opens in a detail window, and its recorded timeline is replayed" width="100%"></td>
  </tr>
  <tr>
    <td><b>Compare</b><br><sub>Pick candidates against a baseline; deltas, verdicts and configuration differences come from <code>POST /api/compare</code>.</sub></td>
    <td><b>Inspect and replay</b><br><sub>Search the history, open any run, and replay its recorded progress. Replays are labelled as recordings, never as new runs.</sub></td>
  </tr>
</table>

## Evidence from real QNX runs

Three stored experiments on a QNX 8.0 guest under QEMU with KVM, recorded on 15 December 2026 in the current
interface. Each is a single run in one virtual machine. The full validation campaign, with its own figures, is in
[`docs/EXPERIMENTS.md`](docs/EXPERIMENTS.md).

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/media/safety-stop.png" alt="Result for an overload at 100,000 pulses/s with 200 µs of receiver work: Safety stop and Partial result labels, a notice explaining that max_outstanding_limit ended the run early, P99 1.14 s, 6,018 deadline misses and 28.62% delivered of accepted, with 6,023 of 21,046 accepted pulses received" width="100%"></td>
    <td width="50%" valign="top"><img src="docs/media/pool-exhaustion.png" alt="Result for a private pulse pool of 100 at 5,000 pulses/s with 500 µs of receiver work: 4,082 sent OK and received, 100.00% delivered of accepted and 40.82% end-to-end of attempted" width="100%"></td>
  </tr>
  <tr>
    <td valign="top"><b>Safety stop, not a completion</b><br><sub>An overload at 100,000 pulses/s against a receiver doing 200 µs of work per pulse. The engine's <code>max_outstanding_limit</code> ended it at 20,000 outstanding pulses, after 21,046 sends. PulseBudget classifies it <i>Safety stop</i>, marks the figures as partial, and reports that 28.62% of accepted pulses were delivered.</sub></td>
    <td valign="top"><b>Private pool exhaustion returns <code>EAGAIN</code></b><br><sub>A 100-pulse private pool at 5,000 pulses/s. 5,918 of 10,000 <code>MsgSendPulse()</code> calls failed with <code>EAGAIN</code>; every accepted pulse arrived. Delivery is therefore 100% of accepted but 40.82% end-to-end, and both figures are shown.</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/media/comparison.png" alt="Comparison workspace with the priority 1 run as baseline and the priority 30 and priority 63 runs as candidates at 5,000 pulses/s: a latency percentile chart and a metric delta table with P50 4.1 µs to 0.9 and 1.0 µs, P99 15.5 µs to 10.5 and 12.3 µs, and maximum latency rising from 41.5 µs to 160 and 87.2 µs" width="88%">
</p>
<p align="center"><sub><b>Pulse priority at 5,000 pulses/s.</b> Against priority 1, priorities 30 and 63 cut P50 latency from 4.1 µs to about 1 µs and P99 from 15.5 µs to 10.5–12.3 µs, while the single worst pulse got slower. One run each, so treat the differences as indicative. The only configuration difference is <code>pulse_priority</code>.</sub></p>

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
    <td width="54%" valign="top"><img src="docs/media/result.png" alt="Result panel for a run of the same preset in the current interface: P99 latency, active-window send rate, deadline misses and delivered of accepted, the latency percentile strip, pulse outcomes and pulse accounting" width="100%"></td>
  </tr>
</table>

The screenshot beside the table shows the result panel for a run of the same preset in the current interface, recorded on a different guest on 15 December 2026, so its figures differ from the table.

The advisor reported the deadline misses at low severity and recommended a follow-up at approximately
4,000 pulses/s, repeated three times to quantify run-to-run variability. The maximum latency reflects host
scheduling in the virtualised environment as much as QNX itself; these figures should not be generalised beyond
the environment in which they were measured.

## Architecture

```
┌──────────────────────────────────────────────────────────────────────────────────────┐
│  Web interface              React 19 · TypeScript · Vite              frontend/      │
│  Command Centre · Experiment Lab · Analytics · Vault                                 │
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
| Frontend (Command Centre, Experiment Lab, Analytics, Vault) | typecheck, lint, 50 Vitest tests and production build pass. Rendered in headless Microsoft Edge at 1920, 1440, 1024, 820 and 390 px (device emulation) against the live backend and real QNX guest, with no horizontal overflow. 18 scripted interaction checks were driven through the Chrome DevTools Protocol, covering filters, drawer focus, replay, `POST /api/compare`, report downloads and delete confirmation. Two of them were 4 s real-QNX runs started, cancelled and deleted through the UI. Not yet tested by hand or in other browsers |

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

All screenshots and animations in `docs/media/` are captured from the production build of the application,
running against the real backend and its stored QNX experiments. Capture uses headless Microsoft Edge or Chrome over
the DevTools protocol. The interactive GIFs draw a pointer that follows the scripted mouse events; nothing else is altered. Encoding requires Python with Pillow
and ffmpeg (on `PATH`, or via `pip install imageio-ffmpeg`).

```powershell
cd frontend; npm run build; npm run preview  # production UI at http://127.0.0.1:4173
node tools\readme\capture.mjs               # stills and GIF frames; never starts an experiment
node tools\readme\capture.mjs live          # additionally records one real 5 s experiment on the QNX target
python tools\readme\encode.py               # encode the recorded frames into docs\media
```

`PB_RUN_ID`, `PB_COMPARE_IDS`, `PB_SAFETY_ID`, `PB_POOL_ID` and `PB_DRAWER_ID` choose the stored runs shown; see the
header of `tools/readme/capture.mjs`.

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

**Uzain Ahmed**<br>
<sub>Creative technology · frontend experience and visual design</sub>

<br>

Built for the **QNX Global Hackathon 2026**<br>
<sub>for real-time engineers, embedded developers and QNX system integrators<br>
who need measured evidence, not assumptions, about pulse delivery.</sub>

<br>

<img src="docs/assets/pulse.svg" alt="" width="100%">

</div>
