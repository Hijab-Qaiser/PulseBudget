# Running reproducible experiments

## Procedure
1. Record the environment:
   * `GET /api/qnx/info` gives `uname`, CPU count and clock period.
   * Note the QEMU command line (`scripts\start-qemu.ps1` parameters: `-Cpus`, `-MemoryMB`, `-Accel`)
     and the host load.
2. Close other heavy workloads on the host. QEMU vCPUs are host threads.
3. Start from a low-load baseline: the `periodic_timer_notifications` scenario.
4. Change **one** parameter at a time. Use `follow_up.suggested_config` from the advisor for rate bisection.
5. Repeat each configuration at least 3 times and compare the runs with `POST /api/compare`. Treat differences
   inside the run-to-run spread as noise.
6. Export each run with `GET /api/reports/{id}?format=json&download=true`. The bundle contains the exact
   configuration, environment, engine version and raw engine output needed to reproduce or audit it.

Example (PowerShell):
```powershell
$body = @{ name = "baseline 1"; scenario_id = "periodic_timer_notifications" } | ConvertTo-Json
$exp = Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8000/api/tests -ContentType application/json -Body $body
do { Start-Sleep 1; $s = Invoke-RestMethod http://127.0.0.1:8000/api/tests/$($exp.id) } while ($s.status -in 'queued','running')
Invoke-RestMethod http://127.0.0.1:8000/api/tests/$($exp.id)/metrics | ConvertTo-Json -Depth 6
```

Direct engine run on the guest, without the backend:
```sh
/tmp/pulsebudget/pulsebudget_engine --run-id manual1 --rate 5000 --duration-ms 3000 --pattern burst \
    --burst-size 50 --deadline-us 1000 --progress-ms 500 > /tmp/pulsebudget/manual1.json
```

## Scenario Lab presets
These presets are **illustrative workloads**, chosen to exercise different traffic shapes. They are not validated
models of automotive, industrial or robotics systems, and they carry no safety meaning.

| id | Shape |
|---|---|
| `automotive_sensor_bursts` | bursts of 40 at an average of 4,000/s, 20 µs handling, 2 ms deadline |
| `industrial_machine_events` | constant 1,000/s, 300 µs handling, 5 ms deadline |
| `robotics_control_notifications` | constant 2,000/s, priority 30, 10 µs handling, 500 µs deadline, spin pacing |
| `periodic_timer_notifications` | constant 100/s (10 ms period), 1 ms deadline: low-load baseline |
| `high_load_ramp` | ramp from 1,000 to 50,000/s over 10 s, 5 µs handling, bounded by safety stops |
| `private_pool_isolation` | 5,000/s with 250 µs handling (estimated utilisation > 1) on a 512-pulse private pool |
| `custom` | defaults, to be edited |

## Interpreting results
* Compare `throughput.send_rate` with `target_average_rate` before blaming the receiver; the sender may not have
  kept its schedule.
* With a private pool, exhaustion shows up as `EAGAIN` in `send_errors` (verified on QNX 8.0): the pulse is
  rejected at send time, not dropped later. Without a pool, `EAGAIN` means the kernel's global pulse memory ran short.
  `not_observed_before_drain_timeout > 0` means pulses were accepted but not received before the drain window ended
  (usually a receiver that is too slow).
* High p99 with low p50 points to occasional scheduling delays (priority, host contention).
  A steadily rising per-interval p50 points to a backlog (receiver too slow).
* All of these numbers describe this VM on this host. **QEMU measurements are environment-specific and do not
  establish physical-hardware real-time guarantees.**
