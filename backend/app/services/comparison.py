"""Comparison Studio: metric deltas between a baseline and candidates.

Percent change is undefined (None) when the baseline is zero or either
value is missing; such rows are marked ``not_comparable`` with a note,
instead of producing infinities or misleading percentages.
"""

from __future__ import annotations

from typing import Any, Callable, Optional

from ..models.analysis import (CandidateComparison, ComparisonReport, ConfigDifference, MetricDelta,
                               MetricsResponse)
from ..models.experiment import ExperimentRecord
from ..utils.timeutil import utcnow
from .advisor import env_fingerprint

# (metric key, unit, higher_is_better, extractor)
MetricSpec = tuple[str, str, bool, Callable[[MetricsResponse], Optional[float]]]

METRICS: list[MetricSpec] = [
    ("send_rate", "pulses/s", True, lambda m: m.measured.send_rate),  # active window: t0 -> sender's last send
    ("overall_send_rate", "pulses/s", True, lambda m: m.derived.overall_send_rate),  # configured window
    ("receive_rate", "pulses/s", True, lambda m: m.measured.receive_rate),
    ("delivery_ratio", "ratio", True, lambda m: m.derived.delivery_ratio),  # received / sent OK
    ("end_to_end_ratio", "ratio", True, lambda m: m.derived.end_to_end_ratio),  # received / attempted
    ("send_failure_rate", "ratio", False, lambda m: m.derived.send_failure_rate),
    ("not_observed_before_drain_timeout", "pulses", False, lambda m: m.measured.not_observed_before_drain_timeout),
    ("latency_p50_us", "us", False, lambda m: m.measured.latency_us.p50),
    ("latency_p95_us", "us", False, lambda m: m.measured.latency_us.p95),
    ("latency_p99_us", "us", False, lambda m: m.measured.latency_us.p99),
    ("latency_max_us", "us", False, lambda m: m.measured.latency_us.max),
    ("deadline_violations", "pulses", False, lambda m: m.measured.deadline_violations),
    ("deadline_violation_ratio", "ratio", False, lambda m: m.derived.deadline_violation_ratio),
    ("peak_outstanding_observed", "pulses", False, lambda m: m.measured.peak_outstanding_observed),
]


def metric_delta(metric: str, unit: str, higher_is_better: bool, base: Optional[float], cand: Optional[float],
                 tolerance_pct: float) -> MetricDelta:
    if base is None or cand is None:
        return MetricDelta(metric=metric, unit=unit, higher_is_better=higher_is_better, baseline=base,
                           candidate=cand, absolute_change=None, percent_change=None, verdict="not_comparable",
                           note="measurement missing in one experiment")
    base_f, cand_f = float(base), float(cand)
    diff = cand_f - base_f
    if base_f == 0:
        if cand_f == 0:
            return MetricDelta(metric=metric, unit=unit, higher_is_better=higher_is_better, baseline=base_f,
                               candidate=cand_f, absolute_change=0.0, percent_change=0.0, verdict="unchanged")
        better = (diff > 0) == higher_is_better
        return MetricDelta(metric=metric, unit=unit, higher_is_better=higher_is_better, baseline=base_f,
                           candidate=cand_f, absolute_change=diff, percent_change=None,
                           verdict="improvement" if better else "regression",
                           note="baseline is zero; percent change undefined")
    pct = diff / abs(base_f) * 100.0
    if abs(pct) <= tolerance_pct:
        verdict = "unchanged"
    else:
        verdict = "improvement" if (diff > 0) == higher_is_better else "regression"
    return MetricDelta(metric=metric, unit=unit, higher_is_better=higher_is_better, baseline=base_f,
                       candidate=cand_f, absolute_change=diff, percent_change=round(pct, 3), verdict=verdict)


def config_differences(a: ExperimentRecord, b: ExperimentRecord) -> list[ConfigDifference]:
    da, db = a.config.model_dump(), b.config.model_dump()
    return [ConfigDifference(field=k, baseline=da.get(k), candidate=db.get(k))
            for k in sorted(set(da) | set(db)) if da.get(k) != db.get(k)]


def comparability_warnings(a: ExperimentRecord, b: ExperimentRecord) -> tuple[list[str], bool]:
    warnings: list[str] = []
    direct = True
    if a.data_source != b.data_source:
        warnings.append(f"Different data sources ({a.data_source.value} vs {b.data_source.value}): synthetic data "
                        "must not be compared with QNX measurements.")
        direct = False
    if env_fingerprint(a.environment) != env_fingerprint(b.environment):
        warnings.append(f"Different environments {env_fingerprint(a.environment)} vs "
                        f"{env_fingerprint(b.environment)}: differences may come from the environment, not the "
                        "configuration.")
        direct = False
    if a.engine_version != b.engine_version:
        warnings.append(f"Different engine versions ({a.engine_version} vs {b.engine_version}).")
    ca, cb = a.config, b.config
    if ca.pattern != cb.pattern:
        warnings.append(f"Different load patterns ({ca.pattern} vs {cb.pattern}).")
        direct = False
    if ca.duration_ms != cb.duration_ms:
        warnings.append("Different durations: counts are not directly comparable; compare rates and ratios.")
    if ca.deadline_us != cb.deadline_us:
        warnings.append("Different deadline thresholds: deadline violation counts are not directly comparable.")
    if ca.interval_ms != cb.interval_ms:
        warnings.append("Different interval widths: per-interval charts are not aligned.")
    for rec in (a, b):
        if rec.status.value != "completed" or rec.engine_status != "completed":
            reason = rec.summary.stop_reason if rec.summary else None
            warnings.append(f"Experiment {rec.id} did not complete normally (status {rec.status.value}"
                            + (f", stop reason {reason}" if reason else "") + ").")
            direct = False
    diffs = config_differences(a, b)
    if len(diffs) > 1:
        warnings.append(f"{len(diffs)} configuration fields differ; effects cannot be attributed to a single change.")
    return warnings, direct


def compare(baseline: tuple[ExperimentRecord, MetricsResponse],
            candidates: list[tuple[ExperimentRecord, MetricsResponse]], tolerance_pct: float) -> ComparisonReport:
    base_rec, base_m = baseline
    out: list[CandidateComparison] = []
    for rec, m in candidates:
        deltas = [metric_delta(key, unit, hib, fn(base_m), fn(m), tolerance_pct) for key, unit, hib, fn in METRICS]
        warnings, direct = comparability_warnings(base_rec, rec)
        out.append(CandidateComparison(candidate_id=rec.id, candidate_name=rec.name, metrics=deltas,
                                       config_differences=config_differences(base_rec, rec), warnings=warnings,
                                       directly_comparable=direct))
    return ComparisonReport(baseline_id=base_rec.id, baseline_name=base_rec.name, tolerance_pct=tolerance_pct,
                            comparisons=out, generated_at=utcnow())
