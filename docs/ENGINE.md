# Native engine (`pulsebudget_engine`)

A C++17 program built with the QNX SDP 8.0 toolchain (`q++ -Vgcc_ntox86_64_cxx`).
It runs one bounded pulse experiment on a QNX target and prints a versioned
JSON result document.

API usage was checked against the QNX SDP 8.0 documentation installed with the SDK
(`target/qnx/usr/help/.../com.qnx.doc.neutrino.lib_ref`) and against the installed
`<sys/neutrino.h>` and `<sys/siginfo.h>` headers.

## Architecture

```
            main thread: progress (stderr JSONL), watchdog, SIGTERM/SIGINT -> stop flag
                 |
   +-------------+--------------+
   |                            |
 sender thread               receiver thread
   | clock_gettime(MONOTONIC)   | TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_RECEIVE, 50 ms)
   | MsgSendPulse(coid, prio,   | MsgReceivePulse(chid, &pulse, ...)
   |   code=1, value=seq)       | clock_gettime(MONOTONIC)  -> recv_ts[seq]
   v                            | busy-wait receiver_delay_us (simulated work)
 private channel  <-------------+
 (ChannelCreate / ChannelCreatePulsePool, _NTO_CHF_PRIVATE)
 side-channel connection (ConnectAttach(0, 0, chid, _NTO_SIDE_CHANNEL, _NTO_COF_CLOEXEC))
```

| QNX call | Use |
|---|---|
| `ChannelCreate(_NTO_CHF_PRIVATE [| _NTO_CHF_FIXED_PRIORITY])` | Private channel; other processes get `EPERM` from `ConnectAttach()`. |
| `ChannelCreatePulsePool(flags, &cfg)` | Used when `--pool-size > 0` (see the pulse pool section below). |
| `ConnectAttach(..., _NTO_SIDE_CHANNEL, _NTO_COF_CLOEXEC)` | Side-channel coid, recommended by the documentation; it is not inherited and doesn't collide with file descriptors. |
| `MsgSendPulse(coid, priority, 1, seq)` | One pulse per sequence id. |
| `TimerTimeout(..., _NTO_TIMEOUT_RECEIVE, ...)` + `MsgReceivePulse()` | Bounded receive (`--receive-timeout-ms`, default 50 ms), so the receiver never blocks indefinitely. |
| `clock_gettime(CLOCK_MONOTONIC)` | All timestamps. |
| `ConnectDetach()`, `ChannelDestroy()` | Always called during cleanup, including after errors and cancellation. |
| `ClockPeriod()`, `_syspage_ptr->num_cpu`, `uname()` | Environment metadata. |

### Thread safety
* Per-pulse arrays: `send_ts` and `send_status` are written only by the sender, and `recv_ts` only by the receiver.
  The other threads read them only after `pthread_join()`, which provides the needed ordering.
* Live counters (`attempted`, `sent_ok`, `received`, flags) are `std::atomic`.
* Termination signals are **not** blocked in the worker threads. The handler only stores to a lock-free
  `std::atomic<bool>`, so it is safe on any thread. This means a high-priority spinning sender or a busy receiver
  on a single-CPU guest cannot starve cancellation.
* A run is reported as `cancelled` only if a worker actually cut it short (the sender stopped early, or the drain
  was shortened). A signal arriving after both threads finished does not relabel a complete run.

### Load patterns
The schedule is deterministic: pulse *i* has a target send time, so pacing lateness can be computed afterwards.

| Pattern | Target time of pulse *i* |
|---|---|
| `constant` | `i / rate` |
| `burst` | `floor(i / burst_size) * burst_size / rate`: bursts sent back-to-back, with the long-run average equal to `rate` |
| `ramp` | Solves `r0·t + (r1−r0)·t²/(2T) = i`, so the instantaneous rate rises linearly from `--ramp-start-rate` (r0) to `--rate` (r1) over the duration T |

Pacing:
* `sleep` (default) uses `clock_nanosleep(TIMER_ABSTIME)`. It yields the CPU, but wake-ups are limited by the clock period.
  Pulses due between ticks go out together as micro-bursts. This is visible in `pacing.lateness_ns`.
* `spin` sleeps until about 1 ms before the target, then busy-waits.
  Timing is more precise, but the sender occupies a CPU, which matters on single-CPU guests.

### Safety bounds (isolated, bounded experiments)
* Hard argument limits: rate ≤ 200,000/s, duration ≤ 120 s, ≤ 5,000,000 pulses, delay ≤ 100 ms.
  The backend applies stricter defaults.
* All per-pulse storage is preallocated before the measured window.
  Capacity is the schedule's upper bound, capped by `--max-pulses`.
* `--max-outstanding` (default 50,000) stops sending once observed outstanding pulses reach the limit,
  which bounds kernel memory used by queued pulses.
* `--eagain-abort` (default 1,000) stops sending after N consecutive `EAGAIN` failures,
  so the engine doesn't keep pushing against kernel resource exhaustion.
* Sending also stops on non-load errors (`EBADF`, `EINVAL`, `EPERM`, `ESRVRFAULT`), or if the receiver exits.
* Watchdog: if the run exceeds duration + drain + 15 s, the stop flag is set.

### Private pulse pools and exhaustion behaviour
The documentation says that when a channel's private pool has no free pulses,
**by default the channel owner is terminated with SIGKILL**. The engine never relies on that default:

* It always sets `_NTO_CHO_CUSTOM_EVENT`, with `event = SIGEV_SEM` on an **anonymous named semaphore**
  (`sem_open(SEM_ANON, O_ANON, ...)`).
  The documentation states that `SIGEV_SEM` must not be used with unnamed semaphores;
  anonymous named semaphores are allowed. The only other permitted event type is `SIGEV_NONE`.
* If that semaphore cannot be created, the engine **refuses to create the pool** and reports `status: error`.
* When the pool is exhausted, the kernel posts the semaphore and does not queue the pulse,
  and **`MsgSendPulse()` fails with `EAGAIN`**. Rejected pulses are counted in `send_failed` / `send_errors`,
  not in `not_observed_before_drain_timeout`.
* `rearm_threshold` defaults to `pool_size / 2`. Notifications are rate-limited by it,
  so `exhaustion_notifications` (the semaphore value after the run) **is not a count of dropped pulses**;
  use the `EAGAIN` count. Only when `--pool-rearm` exceeds `--pool-size` (permanently armed) does the
  semaphore get one post per rejected pulse.
* Sustained exhaustion produces long `EAGAIN` streaks; `--eagain-abort` (default 1,000 consecutive) still applies.

> **Verified on real QNX 8.0 (QEMU guest, 4 vCPUs, 2026-12-13):** with pools of 16, 64 and 100 pulses,
> the first failure was exactly at sequence 16 / 64 when bursts outran the receiver; every rejected pulse
> returned `-1` with `errno = EAGAIN` (11), no pulse was dropped silently (`not_observed = 0`), and the engine was
> never killed. With `--pool-rearm 65 --pool-size 64` the semaphore value (2,872) equalled the number of `EAGAIN`
> failures (2,872). These observations are from one virtualised environment.

### Pulse compression
The documentation says that the kernel compresses pulses when priority, code **and** value are all unchanged,
storing a count with the already-queued pulse.
Every PulseBudget pulse carries a unique value (its sequence id), so compression is not expected to merge pulses.
Duplicates or missing sequence ids would be reported in `counts.duplicates` and `not_observed_before_drain_timeout`.

## Command line

```
pulsebudget_engine --run-id ID --rate N --duration-ms N [--pattern constant|burst|ramp]
  [--burst-size N] [--ramp-start-rate N] [--priority 1..255] [--receiver-delay-us N]
  [--deadline-us N] [--drain-timeout-ms N] [--receive-timeout-ms N] [--interval-ms N]
  [--max-pulses N] [--max-outstanding N] [--eagain-abort N] [--pool-size N] [--pool-rearm N]
  [--fixed-priority] [--sender-thread-priority N] [--receiver-thread-priority N]
  [--sample-limit N] [--progress-ms N] [--pacing sleep|spin] [--pid-file /abs/path] [--output /abs/path]
pulsebudget_engine --version | --print-env | --help
```

Arguments are strictly validated: digits only, explicit ranges, a restricted run-id and path character set,
and no `..` in paths. Invalid input exits with code 2.

| Exit code | Meaning |
|---|---|
| 0 | completed |
| 2 | invalid arguments (no result document) |
| 3 | setup/runtime error (result document with `status: "error"` still printed) |
| 4 | cancelled by SIGTERM/SIGINT/SIGHUP (partial result document printed) |
| 5 | could not write output |

**stdout** carries the result document. **stderr** carries JSON lines:
```
{"type":"started","run_id":"...","pid":12345,"engine_version":"1.0.0"}
{"type":"progress","run_id":"...","elapsed_ms":500,"attempted":500,"sent_ok":500,"send_failed":0,"received":499,"outstanding":1,"phase":"sending"}
{"type":"finished","run_id":"...","status":"completed"}
```

## Result document (`pulsebudget.engine.result`, `schema_version` 1)

| Field | Meaning | Kind |
|---|---|---|
| `counts.attempted` | `MsgSendPulse()` calls made | measured |
| `counts.sent_ok` | calls that returned success | measured |
| `counts.send_failed`, `send_errors[]` | failures, grouped by errno (`EAGAIN`, …) | measured |
| `counts.received` | successful sends whose sequence id was received | measured |
| `counts.not_observed_before_drain_timeout` | `sent_ok − received` | measured |
| `counts.duplicates / unknown_sequence / unexpected_pulse_code` | integrity checks | measured |
| `throughput.send_rate` | `sent_ok / actual send window` (start → the sender's last send; the backend shows it as the *active-window* rate and adds `overall_send_rate` = `sent_ok / duration_ms` beside it) | measured |
| `throughput.receive_rate` | `received / (last receive − start)` | measured |
| `latency_ns.{min,max,mean,stddev,p50,p90,p95,p99,p999}` | per-pulse `recv_ts − send_ts`, nearest-rank percentiles | measured |
| `deadline.violations` | received pulses with latency > `--deadline-us` | measured |
| `outstanding.peak_observed` | max of (`sent_ok − received`), sampled after each successful send | observation, **not kernel queue occupancy** |
| `intervals[]` | per-interval attempts, sends, failures, EAGAIN, receipts, p50/p99/max latency, deadline violations, peak outstanding | measured |
| `pacing.lateness_ns` | actual send time − scheduled time | measured |
| `histogram` | log2 latency buckets from 500 ns to ~1 s, plus overflow | measured |
| `samples.rows` | strided per-pulse trace `[seq, send_offset_ns, recv_offset_ns or −1, errno]` | measured |
| `timing.clock_gettime_overhead_ns` | min/median back-to-back `clock_gettime()` cost | measured |
| `environment` | `uname`, CPU count, clock period, monotonic resolution | measured |

### What latency includes
`send_ts` is taken immediately before `MsgSendPulse()`; `recv_ts` immediately after `MsgReceivePulse()` returns,
before the simulated processing delay. Latency therefore includes:
* kernel pulse delivery,
* scheduling delay before the receiver runs, including priority effects,
* time spent queued behind earlier pulses, including earlier pulses' processing delay,
* two `clock_gettime()` calls (reported separately so they can be accounted for).

Pulses never received are excluded from the latency statistics and reported in
`not_observed_before_drain_timeout`.

## Limitations
* Measurements describe the tested environment only. Under QEMU, virtual CPUs are host threads,
  so host scheduling and emulation dominate timing.
  **QEMU measurements do not establish real-time guarantees on physical hardware.**
* `sleep` pacing is limited by the clock period (typically 1 ms). Compare `throughput.send_rate`
  with `target_average_rate`, and check `pacing.lateness_ns`.
* Priority inheritance: unless `--fixed-priority` is set, the receiver runs at the priority of each pulse it receives.
  `threads.receiver_priority_initial` is the priority before any receive.
* Thread priorities above what the process may use are refused. The engine then falls back to
  inherited priority and records a warning.
* Each run is a single sample. Repeat runs to judge variability.
