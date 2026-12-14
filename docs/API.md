# PulseBudget API contract (v1.0.0)

Base URL: `http://127.0.0.1:8000`. The machine-readable OpenAPI schema is at `/openapi.json` and the
interactive docs at `/docs`. All bodies are JSON unless noted. Timestamps are ISO-8601 UTC.

## Conventions

* **Errors** always have this shape:
  ```json
  {"error": {"code": "validation_error", "message": "request validation failed",
             "details": [{"loc": ["body","config","rate"], "msg": "Input should be greater than or equal to 1", "type": "greater_than_equal"}]}}
  ```
  | HTTP | Typical `code` |
  |---|---|
  | 400 | `invalid_id` |
  | 403 | `synthetic_disabled` |
  | 404 | `not_found` |
  | 409 | `experiment_active`, `not_cancellable`, `not_active`, `no_result` |
  | 422 | `validation_error`, `workload_limit`, `missing_config`, `invalid_request` |
  | 502 | SSH failures: `connection_refused`, `host_key_not_verified`, `auth_failed`, `timeout`, … |
  | 503 | `not_configured` |
* **Lists** use `{"items": [...], "total": N}`.
* **Experiment ids** are 32 lowercase hex characters.
* **Experiment states:** `queued → running → completed | safety_stopped | failed | cancelled`. Only one experiment
  may be `queued` or `running` at a time; a second `POST /api/tests` returns 409 `experiment_active`.
  `safety_stopped` means the engine returned a result but ended the send window early by itself: its safety
  mechanism stopped sending (`counts.safety_stop` = `max_outstanding_limit`, `consecutive_eagain_limit` or
  `receiver_exited`) or the per-run pulse cap was reached (`pulse_cap_reached`). The reason is in
  `summary.stop_reason` and `derived.stop_reason`. It is not a normal completion: the figures cover only the part
  that ran. A user cancel takes precedence (`cancelled`). On startup the backend reclassifies stored records from
  earlier versions using their stored engine result, which it never modifies.
* **Delivery, two ratios:** `delivery_ratio` = `received / sent_ok` is delivery among the pulses the kernel
  *accepted*; it is unaffected by rejected sends. `end_to_end_ratio` = `received / attempted` is end-to-end
  success among *all* send attempts, so rejected sends (for example `EAGAIN`) and pulses not observed before the
  drain timeout count against it.
* **Throughput, three figures:** `target_average_rate` (configured); `send_rate` (the engine's definition,
  unchanged: `sent_ok / active send window`, from the start to the sender's last send — with few bursts this window
  is shorter than `duration_ms`, so it can exceed the target); `overall_send_rate` = `sent_ok / configured send
  window (duration_ms)`, `null` when the run ended early (safety stop, pulse cap or cancel).
* **`data_source`** is `qnx_native_engine` (real guest measurement) or `synthetic` (simulated offline preview).
  The UI must label synthetic data prominently and must never present it as a QNX measurement.
* Metrics are grouped as `measured` (from the engine), `derived` (exact arithmetic on measured values) and
  `estimates` (model-based, from configuration).

## Endpoints

| Method | Path | Purpose | Success |
|---|---|---|---|
| GET | `/api/health` | backend health | 200 `HealthResponse` |
| GET | `/api/qnx/status` | real SSH connectivity check (always 200; inspect booleans and `diagnostics`) | 200 `QnxStatus` |
| GET | `/api/qnx/info` | guest uname, engine `--print-env`, `pidin info` | 200 `QnxInfo` |
| POST | `/api/qnx/deploy?force=false` | upload the engine (skipped if the checksum matches) | 200 `DeployResult` |
| POST | `/api/tests` | start an experiment | 201 `ExperimentRecord` |
| GET | `/api/tests?status=&scenario_id=&limit=&offset=` | list experiments, newest first (configuration history) | 200 `ItemList[ExperimentRecord]` |
| GET | `/api/tests/{id}` | details | 200 `ExperimentRecord` |
| GET | `/api/tests/{id}/metrics` | measured, derived and estimated metrics | 200 `MetricsResponse` (409 `no_result` if none) |
| GET | `/api/tests/{id}/events` | progress via **Server-Sent Events** | 200 `text/event-stream` |
| POST | `/api/tests/{id}/cancel` | request cancellation of the active experiment | 202 `ExperimentRecord` |
| GET | `/api/tests/{id}/advisor` | recommendations | 200 `AdvisorReport` |
| GET | `/api/tests/{id}/replay` | recorded timeline (interval frames, per-pulse samples, events) | 200 `ReplayResponse` |
| DELETE | `/api/tests/{id}` | delete a saved experiment (409 while active) | 204 |
| POST | `/api/compare` | compare experiments | 200 `ComparisonReport` |
| GET | `/api/scenarios` | Scenario Lab presets | 200 `ItemList[Scenario]` |
| GET | `/api/scenarios/{id}` | one preset | 200 `Scenario` |
| GET | `/api/reports/{id}?format=json\|csv\|html&table=summary\|intervals\|samples&download=false` | export | 200 |

## Start an experiment

`POST /api/tests`
```json
{
  "name": "Burst baseline",
  "description": "optional",
  "scenario_id": "automotive_sensor_bursts",
  "execution_mode": "qnx",
  "config": {
    "pattern": "burst", "rate": 4000, "burst_size": 40, "duration_ms": 5000,
    "pulse_priority": 21, "receiver_delay_us": 20, "deadline_us": 2000
  }
}
```
* If `config` is omitted, the scenario's preset configuration is used. One of `config` or `scenario_id` is required.
* `execution_mode`: `qnx` (default) or `synthetic_preview`. The latter needs `PB_ENABLE_SYNTHETIC_PREVIEW=true`.

`ExperimentConfig` fields (unknown fields are rejected):

| Field | Type / range | Default |
|---|---|---|
| `pattern` | `constant` \| `burst` \| `ramp` | `constant` |
| `rate` | 1–200000 pulses/s (backend limit `PB_MAX_RATE`); for ramp, the end rate | 1000 |
| `ramp_start_rate` | 1–200000; **required** for ramp | null |
| `duration_ms` | 100–120000 (backend limit `PB_MAX_DURATION_MS`) | 2000 |
| `burst_size` | 1–10000 | 50 |
| `pulse_priority` | 1–255 (backend limit `PB_MAX_PULSE_PRIORITY`, default 63) | 10 |
| `receiver_delay_us` | 0–100000 | 0 |
| `deadline_us` | 1–10000000 | 1000 |
| `drain_timeout_ms` | 0–30000 | 1000 |
| `receive_timeout_ms` | 1–1000 | 50 |
| `interval_ms` | 10–10000 | 100 |
| `max_pulses` | 1–5000000; must be ≥ expected pulses | 1000000 |
| `max_outstanding` | 1–1000000 | 50000 |
| `eagain_abort` | 1–1000000 | 1000 |
| `pool_size` | 0 (global pool) – 1000000 | 0 |
| `pool_rearm` | 0 (auto) – pool_size+1; requires pool_size > 0 | 0 |
| `fixed_priority` | bool | false |
| `sender_thread_priority`, `receiver_thread_priority` | 0 (inherit) – 255 (backend limit 63) | 0 |
| `sample_limit` | 0–20000 | 2000 |
| `pacing` | `sleep` \| `spin` | `sleep` |

Response `201` (abridged; values from a **synthetic** preview):
```json
{"id": "91d40c9a93084a64819c585ab5a14c01", "name": "Doc example", "status": "queued",
 "execution_mode": "synthetic_preview", "data_source": "synthetic",
 "config": {"pattern": "constant", "rate": 2000.0, "duration_ms": 1000, "...": "..."},
 "created_at": "2026-12-13T10:11:32.319741Z", "started_at": null, "finished_at": null,
 "error": null, "warnings": [], "environment": null, "has_result": false, "summary": null, "remote": null}
```

When the experiment finishes, `GET /api/tests/{id}` includes `environment`, `engine_version`,
`engine_exit_code`, `engine_status`, `warnings` and `summary`:
```json
"summary": {"attempted": 2000, "sent_ok": 2000, "received": 2000, "send_failed": 0, "delivery_ratio": 1.0,
            "end_to_end_ratio": 1.0, "target_average_rate": 2000.0, "send_rate": 2000.0, "overall_send_rate": 2000.0,
            "stop_reason": null, "latency_p50_us": 11.62, "latency_p99_us": 26.969, "deadline_violations": 0}
```

## Event stream (SSE)

`GET /api/tests/{id}/events`. Supports the `Last-Event-ID` header to resume. Every message is:
```
id: 4
event: progress
data: {"seq":4,"time":"2026-12-13T10:11:32.33+00:00","offset_ms":512.3,"type":"progress","data":{"elapsed_ms":500,"attempted":1000,"sent_ok":1000,"send_failed":0,"received":998,"outstanding":2,"phase":"sending"}}
```
| `event` | `data` |
|---|---|
| `state` | `{"status": "queued"\|"running"\|"completed"\|"safety_stopped"\|"failed"\|"cancelled"}` |
| `log` | `{"message": "...", ...}` (connection, deploy, launch command, cancellation steps) |
| `engine_started` | `{"pid": 12345, "engine_version": "1.0.0"}` |
| `progress` | engine counters (every 500 ms) |
| `engine_finished` | `{"status": "completed"\|"cancelled"\|"error"}` |
| `engine_error` | engine-reported error |
| `result` | summary metrics (same shape as `summary`) |
| `error` | `{"code","message","details"}` |
| `end` | `{}`, always last; close the stream |

For finished experiments, the stream replays the recorded events and then sends `end`.
Browser usage: `new EventSource('/api/tests/' + id + '/events')`, listening for each event name.

## Metrics

`GET /api/tests/{id}/metrics` (abridged, **synthetic** example):
```json
{
  "experiment_id": "91d4...", "status": "completed", "data_source": "synthetic", "engine_status": "completed",
  "measured": {
    "attempted": 2000, "sent_ok": 2000, "send_failed": 0, "received": 2000,
    "not_observed_before_drain_timeout": 0, "duplicates": 0, "unknown_sequence": 0,
    "send_errors": [], "receive_errors": [],
    "target_average_rate": 2000.0, "attempt_rate": 2000.0, "send_rate": 2000.0, "receive_rate": 2000.0,
    "latency_us": {"count": 2000, "min": 9.0, "max": 35.296, "mean": 12.876, "stddev": 3.873,
                   "p50": 11.62, "p90": 18.007, "p95": 20.777, "p99": 26.969, "p999": 34.791},
    "deadline_threshold_us": 500.0, "deadline_violations": 0, "peak_outstanding_observed": 0,
    "pacing_lateness_us": {"count": 0}, "pacing_late_over_1ms": 0, "send_window_actual_ms": 1000.0,
    "clock_gettime_overhead_ns": null, "pool_exhaustion_notifications": null,
    "safety_stop": null, "pulse_cap_reached": false, "send_window_target_ms": 1000.0
  },
  "derived": {"delivery_ratio": 1.0, "end_to_end_ratio": 1.0, "send_failure_rate": 0.0, "eagain_rate": 0.0,
              "send_rate_vs_target": 1.0, "overall_send_rate": 2000.0, "overall_send_rate_vs_target": 1.0,
              "stop_reason": null,
              "deadline_violation_ratio": 0.0, "tail_ratio_p99_p50": 2.32, "latency_trend_ratio": 0.998,
              "outstanding_trend": "stable"},
  "estimates": {"receiver_utilization_estimate": 0.04, "receiver_capacity_estimate_pps": 50000.0,
                "notes": ["Estimates are computed from configuration, not measured.", "..."]},
  "intervals": [{"index": 0, "start_offset_ns": 0, "attempted": 200, "sent_ok": 200, "send_failed": 0, "eagain": 0,
                 "received": 200, "deadline_violations": 0, "peak_outstanding": 0,
                 "latency_p50_ns": 11243.8, "latency_p99_ns": 21862.4, "latency_max_ns": 23005.7}],
  "histogram": {"unit": "ns", "upper_bounds_ns": [500, 1000, "...", null], "counts": [0, 0, "..."]},
  "environment": {"sysname": "QNX", "release": "8.0.0", "machine": "x86_64", "num_cpus": 2, "clock_period_ns": 1000000},
  "warnings": [], "limitations": ["Measurements were taken inside the QNX guest; ...", "..."]
}
```
Any derived value whose denominator is zero, or whose input is missing, is `null`.

## Advisor

`GET /api/tests/{id}/advisor` returns (shape; operating-range values illustrative):
```json
{"experiment_id": "...", "data_source": "qnx_native_engine", "generated_at": "...", "advisor_version": "1.0.0",
 "disclaimer": "Recommendations are derived from measurements of the tested environment only ...",
 "operating_range": {"criteria": {...}, "comparable_experiments": 4, "highest_passing_rate": 4000,
                     "lowest_failing_rate": 8000, "passing_experiment_ids": [...], "failing_experiment_ids": [...],
                     "statement": "Across 4 comparable run(s) ... This is an observed range for this environment only, not a guarantee."},
 "recommendations": [{
   "id": "follow_up", "category": "follow_up", "severity": "info", "confidence": "medium",
   "title": "Recommended follow-up experiment",
   "recommendation": "Run the same configuration at about 4000 pulses/s average, and repeat each point at least 3 times ...",
   "evidence": [{"metric": "passes_criteria", "value": true, "threshold": null, "source": "derived"}],
   "reasoning": "No failing rate is known yet; double the rate to find the limit.",
   "limitations": "Changes only the rate; vary other parameters separately ...",
   "suggested_config": {"pattern": "constant", "rate": 4000, "...": "..."}}]}
```
* `category`: `rate`, `receiver`, `priority`, `queue_resources`, `pulse_pool`, `deadline`, `operating_range`,
  `follow_up` or `measurement_quality`.
* `severity`: `info`, `low`, `medium` or `high`.
* `operating_range` is `null` for synthetic data.
* `suggested_config` can be posted back as `config` to run the follow-up.
* See [ADVISOR.md](ADVISOR.md) for the rules.

## Compare

`POST /api/compare`
```json
{"baseline_id": "<id>", "candidate_ids": ["<id>", "<id>"], "tolerance_pct": 1.0}
```
Response (illustrative values):
```json
{"baseline_id": "...", "baseline_name": "...", "tolerance_pct": 1.0, "generated_at": "...",
 "comparisons": [{
   "candidate_id": "...", "candidate_name": "...", "directly_comparable": true,
   "warnings": ["Different durations: counts are not directly comparable; compare rates and ratios."],
   "config_differences": [{"field": "rate", "baseline": 1000.0, "candidate": 2000.0}],
   "metrics": [{"metric": "latency_p99_us", "unit": "us", "higher_is_better": false, "baseline": 26.9,
                "candidate": 31.2, "absolute_change": 4.3, "percent_change": 15.985, "verdict": "regression", "note": null}]}]}
```
* Compared metrics: `send_rate`, `overall_send_rate`, `receive_rate`, `delivery_ratio`, `end_to_end_ratio`,
  `send_failure_rate`,
  `not_observed_before_drain_timeout`, `latency_p50_us`, `latency_p95_us`, `latency_p99_us`, `latency_max_us`,
  `deadline_violations`, `deadline_violation_ratio` and `peak_outstanding_observed`.
* `verdict` is `improvement`, `regression`, `unchanged` or `not_comparable`.
* `percent_change` is `null` when the baseline is 0 (with a `note`) or a value is missing.
* `directly_comparable: false` means a different data source, environment or pattern, or a run that did not complete.

## Replay

`GET /api/tests/{id}/replay`
```json
{"experiment_id": "...", "data_source": "...", "status": "completed", "interval_ms": 100, "send_window_ms": 1000,
 "frames": [ /* same objects as metrics.intervals */ ],
 "samples": {"stride": 1, "fields": "seq,send_offset_ns,recv_offset_ns(-1 if not observed),send_errno",
             "rows": [[0, 20000000, 20012000, 0], [1, 20500000, -1, 11]]},
 "events": [ /* recorded SSE events */ ]}
```

## Reports

* `format=json`: a bundle with `report_schema: "pulsebudget.report"`, the experiment, metrics, advisor,
  the raw `engine_result` and events.
* `format=csv&table=summary|intervals|samples`: cells starting with `= + - @` are prefixed with `'`.
* `format=html`: a self-contained report with environment, configuration, results, timeline, advisor and limitations.
  Synthetic data gets a prominent banner.
* `download=true` adds `Content-Disposition: attachment`.

Reports are produced on request only; nothing is published or uploaded.

## QNX endpoints

`GET /api/qnx/status` (illustrative shape: no QNX guest has been connected yet, so these values are not captured output):
```json
{"configured": true, "host": "127.0.0.1", "port": 2222, "username": "root",
 "reachable": true, "authenticated": true, "host_key_verified": true, "engine_deployed": true,
 "engine_version": "1.0.0", "round_trip_ms": 85.3, "uname": "QNX localhost 8.0.0 ... x86pc x86_64",
 "checked_at": "...", "diagnostics": []}
```
On failure, the booleans show how far the check got, and `diagnostics[]` carries `{level, code, message, hint}`.
