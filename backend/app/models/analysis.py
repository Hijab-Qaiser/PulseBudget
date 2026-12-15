"""Response models for metrics, advisor, comparison, replay, scenarios and
QNX connectivity."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

from .common import DataSource, ExperimentStatus
from .experiment import ExperimentConfig

# --------------------------------------------------------------------------
# Metrics
# --------------------------------------------------------------------------


class LatencyUs(BaseModel):
    count: int
    min: Optional[float] = None
    max: Optional[float] = None
    mean: Optional[float] = None
    stddev: Optional[float] = None
    p50: Optional[float] = None
    p90: Optional[float] = None
    p95: Optional[float] = None
    p99: Optional[float] = None
    p999: Optional[float] = None


class MeasuredMetrics(BaseModel):
    """Values measured by the native engine on the guest (or, for synthetic
    previews, simulated - see ``data_source``)."""

    attempted: int
    sent_ok: int
    send_failed: int
    received: int
    not_observed_before_drain_timeout: int
    duplicates: int
    unknown_sequence: int
    send_errors: list[dict[str, Any]]
    receive_errors: list[dict[str, Any]]
    target_average_rate: float
    attempt_rate: Optional[float]
    send_rate: Optional[float]
    receive_rate: Optional[float]
    latency_us: LatencyUs
    deadline_threshold_us: float
    deadline_violations: int
    peak_outstanding_observed: int
    pacing_lateness_us: Optional[LatencyUs] = None
    pacing_late_over_1ms: Optional[int] = None
    send_window_actual_ms: Optional[float] = None
    clock_gettime_overhead_ns: Optional[dict[str, Any]] = None
    pool_exhaustion_notifications: Optional[int] = None
    safety_stop: Optional[str] = None
    pulse_cap_reached: bool = False
    send_window_target_ms: Optional[float] = Field(None, description="Configured send window (duration_ms).")


class DerivedMetrics(BaseModel):
    """Computed by the backend from measured values (exact arithmetic on
    measurements, no modelling)."""

    delivery_ratio: Optional[float] = Field(
        None, description="Delivery among accepted pulses: received / sent OK. Rejected sends are not in it.")
    end_to_end_ratio: Optional[float] = Field(
        None, description="End-to-end success among attempted pulses: received / attempted.")
    send_failure_rate: Optional[float]
    eagain_rate: Optional[float]
    send_rate_vs_target: Optional[float] = Field(
        None, description="Active-window send rate (engine send_rate) / target average rate.")
    overall_send_rate: Optional[float] = Field(
        None, description="Sent OK / configured send window (duration_ms). None when the run ended early.")
    overall_send_rate_vs_target: Optional[float] = None
    stop_reason: Optional[str] = Field(
        None, description="Engine safety stop reason, or pulse_cap_reached; None for a full run.")
    deadline_violation_ratio: Optional[float]
    tail_ratio_p99_p50: Optional[float]
    latency_trend_ratio: Optional[float] = Field(
        None, description="Median of per-interval p50 in the last third / first third of the send window."
    )
    outstanding_trend: Optional[str] = None


class EstimatedMetrics(BaseModel):
    """Model-based estimates from configuration. NOT measurements."""

    receiver_utilization_estimate: Optional[float] = Field(
        None, description="target_average_rate x receiver_delay; ignores per-pulse kernel/scheduling overhead."
    )
    receiver_capacity_estimate_pps: Optional[float] = Field(
        None, description="1 / receiver_delay; an upper bound that ignores overhead."
    )
    notes: list[str] = []


class MetricsResponse(BaseModel):
    experiment_id: str
    status: ExperimentStatus
    data_source: DataSource
    engine_status: Optional[str]
    measured: MeasuredMetrics
    derived: DerivedMetrics
    estimates: EstimatedMetrics
    intervals: list[dict[str, Any]]
    histogram: dict[str, Any]
    environment: dict[str, Any]
    warnings: list[str]
    limitations: list[str]


# --------------------------------------------------------------------------
# Advisor
# --------------------------------------------------------------------------


class Evidence(BaseModel):
    metric: str
    value: Any
    threshold: Optional[Any] = None
    source: Literal["measured", "derived", "estimate", "configuration", "history"] = "measured"


class Recommendation(BaseModel):
    id: str
    category: Literal[
        "rate",
        "receiver",
        "priority",
        "queue_resources",
        "pulse_pool",
        "deadline",
        "operating_range",
        "follow_up",
        "measurement_quality",
    ]
    severity: Literal["info", "low", "medium", "high"]
    confidence: Literal["low", "medium", "high"]
    title: str
    recommendation: str
    evidence: list[Evidence]
    reasoning: str
    limitations: str
    suggested_config: Optional[dict[str, Any]] = None


class OperatingRange(BaseModel):
    criteria: dict[str, Any]
    comparable_experiments: int
    highest_passing_rate: Optional[float] = None
    lowest_failing_rate: Optional[float] = None
    passing_experiment_ids: list[str] = []
    failing_experiment_ids: list[str] = []
    statement: str


class AdvisorReport(BaseModel):
    experiment_id: str
    data_source: DataSource
    generated_at: datetime
    advisor_version: str
    recommendations: list[Recommendation]
    operating_range: Optional[OperatingRange] = None
    disclaimer: str


# --------------------------------------------------------------------------
# Comparison
# --------------------------------------------------------------------------


class CompareRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    baseline_id: str = Field(..., pattern=r"^[0-9a-f]{32}$")
    candidate_ids: list[str] = Field(..., min_length=1, max_length=10)
    tolerance_pct: float = Field(1.0, ge=0, le=100, description="Changes within +/- tolerance are 'unchanged'.")


class MetricDelta(BaseModel):
    metric: str
    unit: str
    higher_is_better: bool
    baseline: Optional[float]
    candidate: Optional[float]
    absolute_change: Optional[float]
    percent_change: Optional[float]
    verdict: Literal["improvement", "regression", "unchanged", "not_comparable"]
    note: Optional[str] = None


class ConfigDifference(BaseModel):
    field: str
    baseline: Any
    candidate: Any


class CandidateComparison(BaseModel):
    candidate_id: str
    candidate_name: str
    metrics: list[MetricDelta]
    config_differences: list[ConfigDifference]
    warnings: list[str]
    directly_comparable: bool


class ComparisonReport(BaseModel):
    baseline_id: str
    baseline_name: str
    tolerance_pct: float
    comparisons: list[CandidateComparison]
    generated_at: datetime


# --------------------------------------------------------------------------
# Scenarios
# --------------------------------------------------------------------------


class Scenario(BaseModel):
    id: str
    name: str
    category: str
    description: str
    workload_notes: str
    disclaimer: str
    config: ExperimentConfig


# --------------------------------------------------------------------------
# Replay
# --------------------------------------------------------------------------


class ReplayResponse(BaseModel):
    experiment_id: str
    data_source: DataSource
    status: ExperimentStatus
    interval_ms: int
    send_window_ms: int
    frames: list[dict[str, Any]]
    samples: dict[str, Any]
    events: list[dict[str, Any]]


# --------------------------------------------------------------------------
# QNX connectivity
# --------------------------------------------------------------------------


class Diagnostic(BaseModel):
    level: Literal["info", "warning", "error"]
    code: str
    message: str
    hint: Optional[str] = None


class QnxStatus(BaseModel):
    configured: bool
    host: Optional[str]
    port: int
    username: Optional[str]
    reachable: bool
    authenticated: bool
    host_key_verified: bool
    engine_deployed: bool
    engine_version: Optional[str] = None
    round_trip_ms: Optional[float] = None
    uname: Optional[str] = None
    checked_at: datetime
    diagnostics: list[Diagnostic]


class QnxInfo(BaseModel):
    host: str
    uname: dict[str, str]
    engine_environment: Optional[dict[str, Any]] = None
    pidin_info: Optional[str] = None
    collected_at: datetime
    diagnostics: list[Diagnostic]


class DeployResult(BaseModel):
    uploaded: bool
    remote_path: str
    local_path: str
    sha256: str
    engine_version: Optional[str]
    diagnostics: list[Diagnostic]


class HealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    app: str
    version: str
    time: datetime
    data_dir_writable: bool
    qnx_configured: bool
    local_engine_built: bool
    synthetic_preview_enabled: bool
    active_experiment_id: Optional[str]
    environment_note: Optional[str] = None
    startup_status: Optional[str] = None
