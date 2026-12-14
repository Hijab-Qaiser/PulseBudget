"""SYNTHETIC result generator - for automated tests and optional offline UI
previews ONLY.

It produces documents in the engine's result schema so that the rest of
the pipeline can be exercised without a QNX target, but every document is
labelled ``data_source = "synthetic"`` and ``environment.sysname =
"SYNTHETIC"``. The model is a crude fluid queue approximation; it is NOT a
model of QNX behaviour and its numbers must never be presented as
measurements.
"""

from __future__ import annotations

import hashlib
import math
import random
from typing import Any, Optional

from ..models.experiment import ExperimentConfig

SYNTHETIC_LABEL = "SYNTHETIC - simulated data, not a QNX measurement"

_BASE_LATENCY_NS = 9_000.0      # arbitrary illustrative constant
_BASE_SERVICE_NS = 3_000.0      # arbitrary illustrative constant
_GLOBAL_POOL_LIMIT = 40_000     # arbitrary illustrative constant


def _rate_at(cfg: ExperimentConfig, t_s: float) -> float:
    if cfg.pattern == "ramp":
        r0 = cfg.ramp_start_rate or cfg.rate
        return r0 + (cfg.rate - r0) * t_s / (cfg.duration_ms / 1000.0)
    return cfg.rate


def _percentile(sorted_vals: list[float], p: float) -> Optional[float]:
    if not sorted_vals:
        return None
    rank = max(1, math.ceil(p / 100.0 * len(sorted_vals)))
    return sorted_vals[min(rank, len(sorted_vals)) - 1]


def generate_synthetic_result(run_id: str, cfg: ExperimentConfig,
                              cancelled_fraction: Optional[float] = None,
                              seed: Optional[int] = None) -> dict[str, Any]:
    if seed is None:
        seed = int(hashlib.sha256(run_id.encode()).hexdigest()[:8], 16)
    rng = random.Random(seed)

    interval_ns = cfg.interval_ms * 1_000_000
    window_ns = cfg.duration_ms * 1_000_000
    if cancelled_fraction is not None:
        window_ns = int(window_ns * max(0.0, min(1.0, cancelled_fraction)))
    service_ns = _BASE_SERVICE_NS + cfg.receiver_delay_us * 1000.0
    deadline_ns = cfg.deadline_us * 1000

    backlog = 0.0
    intervals: list[dict[str, Any]] = []
    all_lat: list[float] = []
    attempted = sent_ok = failed = eagain_total = received = violations_est = 0
    peak_outstanding = 0
    dropped_pool = 0
    safety_stop = None
    t = 0
    idx = 0
    while t < window_ns:
        width = min(interval_ns, window_ns - t)
        mid_s = (t + width / 2) / 1e9
        arrivals = int(round(_rate_at(cfg, mid_s) * width / 1e9))
        if cfg.pattern == "burst":
            arrivals = int(round(cfg.rate * width / 1e9))
        capacity = width / service_ns
        ok = arrivals
        eagain = 0
        if cfg.pool_size == 0 and backlog + arrivals > _GLOBAL_POOL_LIMIT:
            eagain = int(backlog + arrivals - _GLOBAL_POOL_LIMIT)
            ok = arrivals - eagain
        dropped = 0
        if cfg.pool_size > 0 and backlog + ok > cfg.pool_size:
            dropped = int(backlog + ok - cfg.pool_size)
        backlog = max(0.0, backlog + ok - dropped - capacity)
        served = max(0, ok - dropped)
        outstanding = int(backlog)
        peak_outstanding = max(peak_outstanding, outstanding)
        burst_extra = (cfg.burst_size / 2.0) * service_ns if cfg.pattern == "burst" else 0.0
        queue_ns = backlog * service_ns + burst_extra
        lats = sorted(
            _BASE_LATENCY_NS + queue_ns * rng.random() * 2 + rng.expovariate(1 / 4000.0)
            for _ in range(min(served, 200))
        )
        viol_frac = (sum(1 for v in lats if v > deadline_ns) / len(lats)) if lats else 0.0
        viol = int(round(viol_frac * served))
        all_lat.extend(lats)
        attempted += arrivals
        sent_ok += ok
        failed += eagain
        eagain_total += eagain
        received += served
        dropped_pool += dropped
        violations_est += viol
        intervals.append({
            "index": idx, "start_offset_ns": t, "attempted": arrivals, "sent_ok": ok, "send_failed": eagain,
            "eagain": eagain, "received": served, "deadline_violations": viol, "peak_outstanding": outstanding,
            "latency_p50_ns": _percentile(lats, 50), "latency_p99_ns": _percentile(lats, 99),
            "latency_max_ns": lats[-1] if lats else None,
        })
        if outstanding >= cfg.max_outstanding:
            safety_stop = "max_outstanding_limit"
            break
        t += width
        idx += 1

    all_lat.sort()
    n = len(all_lat)
    mean = sum(all_lat) / n if n else None
    std = math.sqrt(sum((v - mean) ** 2 for v in all_lat) / n) if n else None
    samples = []
    stride = max(1, math.ceil(attempted / cfg.sample_limit)) if cfg.sample_limit else 1
    if cfg.sample_limit:
        for seq in range(0, attempted, stride):
            send_off = int(seq / max(1.0, cfg.target_average_rate) * 1e9)
            lat = all_lat[rng.randrange(n)] if n else 0
            samples.append([seq, send_off, int(send_off + lat), 0])

    status = "cancelled" if cancelled_fraction is not None else "completed"
    send_window_s = max(window_ns / 1e9, 1e-9)
    return {
        "schema": "pulsebudget.engine.result",
        "schema_version": 1,
        "engine_version": "synthetic",
        "data_source": "synthetic",
        "synthetic_label": SYNTHETIC_LABEL,
        "run_id": run_id,
        "status": status,
        "error": None,
        "config": cfg.model_dump(),
        "environment": {"sysname": "SYNTHETIC", "release": "n/a", "version": "n/a", "machine": "n/a",
                        "num_cpus": None, "clock_period_ns": None, "synthetic": True},
        "channel": {"private": True, "fixed_priority": cfg.fixed_priority,
                    "pulse_pool": {"enabled": cfg.pool_size > 0, "num_pulses": cfg.pool_size or None,
                                   "exhaustion_notifications": (1 if dropped_pool else 0) if cfg.pool_size else None}},
        "timing": {"clock": "simulated", "send_window_actual_ns": window_ns,
                   "clock_gettime_overhead_ns": None},
        "counts": {"attempted": attempted, "sent_ok": sent_ok, "send_failed": failed, "received": received,
                   "not_observed_before_drain_timeout": sent_ok - received, "duplicates": 0,
                   "unknown_sequence": 0, "unexpected_pulse_code": 0, "received_despite_send_error": 0,
                   "receive_timeouts": 0, "capacity": attempted, "pulse_cap_reached": False,
                   "safety_stop": safety_stop},
        "send_errors": ([{"errno": 11, "name": "EAGAIN", "message": "simulated", "count": eagain_total}]
                        if eagain_total else []),
        "receive_errors": [],
        "throughput": {
            "target_average_rate": cfg.target_average_rate,
            "attempt_rate": attempted / send_window_s,
            "send_rate": sent_ok / send_window_s,
            "receive_rate": received / send_window_s,
            "delivery_ratio": (received / sent_ok) if sent_ok else None,
        },
        "latency_ns": {"count": received, "min": all_lat[0] if n else None, "max": all_lat[-1] if n else None,
                       "mean": mean, "stddev": std, "p50": _percentile(all_lat, 50), "p90": _percentile(all_lat, 90),
                       "p95": _percentile(all_lat, 95), "p99": _percentile(all_lat, 99),
                       "p999": _percentile(all_lat, 99.9)},
        "deadline": {"threshold_ns": deadline_ns, "violations": violations_est,
                     "violation_ratio": (violations_est / received) if received else None,
                     "unobserved_pulses_excluded": sent_ok - received},
        "outstanding": {"peak_observed": peak_outstanding, "definition": "simulated backlog"},
        "pacing": {"mode": cfg.pacing, "lateness_ns": {"count": 0}, "late_over_1ms": 0},
        "histogram": {"unit": "ns", "upper_bounds_ns": [], "counts": []},
        "intervals": intervals,
        "samples": {"stride": stride, "fields": "seq,send_offset_ns,recv_offset_ns(-1 if not observed),send_errno",
                    "rows": samples},
        "threads": {},
        "warnings": [SYNTHETIC_LABEL],
        "measurement_notes": [SYNTHETIC_LABEL],
    }
