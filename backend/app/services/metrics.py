"""Turns a stored engine result into the metrics API representation,
separating measured values, exact derivations and model-based estimates."""

from __future__ import annotations

import statistics
from typing import Any, Optional

from ..models.analysis import DerivedMetrics, EstimatedMetrics, LatencyUs, MeasuredMetrics, MetricsResponse
from ..models.common import DataSource
from ..models.experiment import ExperimentRecord
from .synthetic import SYNTHETIC_LABEL

LIMITATIONS = [
    "Measurements were taken inside the QNX guest; under QEMU (or any hypervisor) they reflect host scheduling and "
    "virtualisation effects and do not establish real-time guarantees on physical hardware.",
    "Latency spans the sender timestamp before MsgSendPulse() to the receiver timestamp after MsgReceivePulse(); it "
    "includes scheduling, queueing behind earlier pulses and two clock_gettime() calls.",
    "'Outstanding' is an application-level observation (successful sends minus recorded receipts), not kernel queue "
    "occupancy.",
    "Pulses not observed before the drain timeout are counted separately and excluded from latency statistics.",
    "Results describe a single run; repeat runs to judge variability before drawing conclusions.",
]


def safe_div(num: Optional[float], den: Optional[float]) -> Optional[float]:
    if num is None or den is None or den == 0:
        return None
    return num / den


def stop_reason(result: dict[str, Any]) -> Optional[str]:
    """Why the engine's send window ended early on its own, or None.

    ``counts.safety_stop`` is set by the engine's safety mechanism
    (max_outstanding_limit, consecutive_eagain_limit, receiver_exited);
    ``pulse_cap_reached`` means the per-run pulse cap (``max_pulses``) ended
    sending. Either way the configured schedule was not fully executed."""
    counts = result.get("counts") or {}
    if counts.get("safety_stop"):
        return str(counts["safety_stop"])
    if counts.get("pulse_cap_reached"):
        return "pulse_cap_reached"
    return None


def send_window_target_s(result: dict[str, Any]) -> Optional[float]:
    ns = (result.get("timing") or {}).get("send_window_target_ns")
    if not ns:
        ms = (result.get("config") or {}).get("duration_ms")
        ns = ms * 1_000_000 if ms else None
    return None if not ns else ns / 1e9


def overall_send_rate(result: dict[str, Any]) -> Optional[float]:
    """Accepted pulses (sent OK) per second of the *configured* send window.

    Defined only when the engine executed the whole schedule (engine status
    ``completed`` and no stop reason); for a run that ended early the
    configured window does not describe what ran, so None is returned. The
    engine's own ``send_rate`` (sent OK / actual window from start to the
    sender's last send) is reported unchanged as the active-window rate."""
    if result.get("status") != "completed" or stop_reason(result):
        return None
    sent_ok = (result.get("counts") or {}).get("sent_ok")
    return safe_div(sent_ok, send_window_target_s(result))


def end_to_end_ratio(result: dict[str, Any]) -> Optional[float]:
    """Received / attempted: end-to-end success among every pulse the sender
    tried, counting rejected sends (e.g. EAGAIN) as unsuccessful. Contrast
    with ``delivery_ratio`` = received / sent OK (accepted pulses only)."""
    counts = result.get("counts") or {}
    return safe_div(counts.get("received"), counts.get("attempted"))


def ns_to_us(v: Optional[float]) -> Optional[float]:
    return None if v is None else round(float(v) / 1000.0, 3)


def latency_us(lat: dict[str, Any]) -> LatencyUs:
    return LatencyUs(count=int(lat.get("count", 0)),
                     **{k: ns_to_us(lat.get(k)) for k in ("min", "max", "mean", "stddev", "p50", "p90", "p95",
                                                           "p99", "p999")})


def latency_trend_ratio(intervals: list[dict[str, Any]], window_ns: Optional[int]) -> Optional[float]:
    """Median per-interval p50 of the last third of the send window divided by
    that of the first third. None if either third has no latency data."""
    if not intervals or not window_ns:
        return None
    third = window_ns / 3.0
    first = [iv["latency_p50_ns"] for iv in intervals
             if iv.get("latency_p50_ns") is not None and iv["start_offset_ns"] < third]
    last = [iv["latency_p50_ns"] for iv in intervals
            if iv.get("latency_p50_ns") is not None and 2 * third <= iv["start_offset_ns"] < window_ns]
    if not first or not last:
        return None
    return safe_div(statistics.median(last), statistics.median(first))


def outstanding_trend(intervals: list[dict[str, Any]], window_ns: Optional[int]) -> Optional[str]:
    if not intervals or not window_ns:
        return None
    vals = [iv.get("peak_outstanding", 0) for iv in intervals if iv["start_offset_ns"] < window_ns]
    if len(vals) < 3:
        return None
    k = max(1, len(vals) // 3)
    a, b = statistics.mean(vals[:k]), statistics.mean(vals[-k:])
    if b > max(10.0, 2.0 * a):
        return "growing"
    if a > max(10.0, 2.0 * b):
        return "shrinking"
    return "stable"


def build_metrics(record: ExperimentRecord, result: dict[str, Any]) -> MetricsResponse:
    counts = result.get("counts", {})
    thr = result.get("throughput", {})
    lat = result.get("latency_ns", {})
    deadline = result.get("deadline", {})
    timing = result.get("timing", {})
    pacing = result.get("pacing", {})
    pool = (result.get("channel") or {}).get("pulse_pool") or {}
    send_errors = result.get("send_errors", [])
    intervals = result.get("intervals", [])
    cfg = record.config

    attempted = counts.get("attempted", 0)
    sent_ok = counts.get("sent_ok", 0)
    received = counts.get("received", 0)
    eagain = sum(e.get("count", 0) for e in send_errors if e.get("name") == "EAGAIN")
    window_ns = cfg.duration_ms * 1_000_000

    measured = MeasuredMetrics(
        attempted=attempted, sent_ok=sent_ok, send_failed=counts.get("send_failed", 0), received=received,
        not_observed_before_drain_timeout=counts.get("not_observed_before_drain_timeout", 0),
        duplicates=counts.get("duplicates", 0), unknown_sequence=counts.get("unknown_sequence", 0),
        send_errors=send_errors, receive_errors=result.get("receive_errors", []),
        target_average_rate=thr.get("target_average_rate", cfg.target_average_rate),
        attempt_rate=thr.get("attempt_rate"), send_rate=thr.get("send_rate"), receive_rate=thr.get("receive_rate"),
        latency_us=latency_us(lat),
        deadline_threshold_us=deadline.get("threshold_ns", cfg.deadline_us * 1000) / 1000.0,
        deadline_violations=deadline.get("violations", 0),
        peak_outstanding_observed=(result.get("outstanding") or {}).get("peak_observed", 0),
        pacing_lateness_us=latency_us(pacing["lateness_ns"]) if isinstance(pacing.get("lateness_ns"), dict) else None,
        pacing_late_over_1ms=pacing.get("late_over_1ms"),
        send_window_actual_ms=(timing["send_window_actual_ns"] / 1e6) if timing.get("send_window_actual_ns") else None,
        clock_gettime_overhead_ns=timing.get("clock_gettime_overhead_ns"),
        pool_exhaustion_notifications=pool.get("exhaustion_notifications"),
        safety_stop=counts.get("safety_stop"),
        pulse_cap_reached=bool(counts.get("pulse_cap_reached", False)),
        send_window_target_ms=(lambda w: None if w is None else w * 1000.0)(send_window_target_s(result)),
    )

    derived = DerivedMetrics(
        delivery_ratio=safe_div(received, sent_ok),
        end_to_end_ratio=end_to_end_ratio(result),
        send_failure_rate=safe_div(counts.get("send_failed", 0), attempted),
        eagain_rate=safe_div(eagain, attempted),
        send_rate_vs_target=safe_div(thr.get("send_rate"), thr.get("target_average_rate")),
        overall_send_rate=overall_send_rate(result),
        overall_send_rate_vs_target=safe_div(overall_send_rate(result), thr.get("target_average_rate")),
        stop_reason=stop_reason(result),
        deadline_violation_ratio=safe_div(deadline.get("violations", 0), received),
        tail_ratio_p99_p50=safe_div(lat.get("p99"), lat.get("p50")),
        latency_trend_ratio=latency_trend_ratio(intervals, window_ns),
        outstanding_trend=outstanding_trend(intervals, window_ns),
    )

    est = EstimatedMetrics(notes=["Estimates are computed from configuration, not measured."])
    if cfg.receiver_delay_us > 0:
        est.receiver_utilization_estimate = round(cfg.target_average_rate * cfg.receiver_delay_us / 1e6, 4)
        est.receiver_capacity_estimate_pps = round(1e6 / cfg.receiver_delay_us, 1)
        est.notes.append("Utilisation > 1.0 means the configured processing delay alone exceeds the arrival "
                         "budget; a backlog is expected regardless of QNX behaviour.")

    warnings = list(record.warnings)
    limitations = list(LIMITATIONS)
    if record.data_source == DataSource.synthetic:
        limitations.insert(0, SYNTHETIC_LABEL)

    return MetricsResponse(
        experiment_id=record.id, status=record.status, data_source=record.data_source,
        engine_status=result.get("status"), measured=measured, derived=derived, estimates=est,
        intervals=intervals, histogram=result.get("histogram", {}), environment=result.get("environment", {}),
        warnings=warnings, limitations=limitations,
    )
