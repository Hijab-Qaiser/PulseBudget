"""Experiment configuration (validated input) and experiment records."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator

from .common import DataSource, ErrorBody, ExecutionMode, ExperimentStatus


class ExperimentConfig(BaseModel):
    """Parameters passed to the native engine. Absolute bounds here mirror the
    engine's hard limits; deployment-specific (stricter) limits from settings
    are enforced additionally by ``services.validation``."""

    model_config = ConfigDict(extra="forbid")

    pattern: Literal["constant", "burst", "ramp"] = "constant"
    rate: float = Field(1000.0, ge=1, le=200000, description="Pulses/s. constant/burst: average rate; ramp: end rate.")
    ramp_start_rate: Optional[float] = Field(None, ge=1, le=200000, description="Ramp only: start rate (pulses/s).")
    duration_ms: int = Field(2000, ge=100, le=120000, description="Send window in milliseconds.")
    burst_size: int = Field(50, ge=1, le=10000, description="Burst only: pulses sent back-to-back per burst.")
    pulse_priority: int = Field(10, ge=1, le=255, description="Priority passed to MsgSendPulse().")
    receiver_delay_us: int = Field(0, ge=0, le=100000, description="Simulated per-pulse receiver work (busy-wait).")
    deadline_us: int = Field(1000, ge=1, le=10_000_000, description="Latency threshold for deadline violations.")
    drain_timeout_ms: int = Field(1000, ge=0, le=30000, description="Time allowed after sending for delivery.")
    receive_timeout_ms: int = Field(50, ge=1, le=1000, description="Bound for each MsgReceivePulse() call.")
    interval_ms: int = Field(100, ge=10, le=10000, description="Width of per-interval activity buckets.")
    max_pulses: int = Field(1_000_000, ge=1, le=5_000_000, description="Hard cap on attempted pulses.")
    max_outstanding: int = Field(50000, ge=1, le=1_000_000, description="Safety stop on observed outstanding pulses.")
    eagain_abort: int = Field(1000, ge=1, le=1_000_000, description="Stop after N consecutive EAGAIN send failures.")
    pool_size: int = Field(0, ge=0, le=1_000_000, description="0 = kernel global pool; >0 = private pulse pool.")
    pool_rearm: int = Field(0, ge=0, le=1_000_001, description="Private pool notification rearm threshold (0 = auto).")
    fixed_priority: bool = Field(False, description="Create the channel with _NTO_CHF_FIXED_PRIORITY.")
    sender_thread_priority: int = Field(0, ge=0, le=255, description="0 = inherit.")
    receiver_thread_priority: int = Field(0, ge=0, le=255, description="0 = inherit.")
    sample_limit: int = Field(2000, ge=0, le=20000, description="Per-pulse trace samples kept for replay.")
    pacing: Literal["sleep", "spin"] = Field("sleep", description="Sender pacing strategy.")

    @model_validator(mode="after")
    def _cross_field(self) -> "ExperimentConfig":
        if self.pattern == "ramp" and self.ramp_start_rate is None:
            raise ValueError("ramp_start_rate is required when pattern is 'ramp'")
        if self.pool_size == 0 and self.pool_rearm != 0:
            raise ValueError("pool_rearm requires pool_size > 0")
        if self.pool_size > 0 and self.pool_rearm > self.pool_size + 1:
            raise ValueError("pool_rearm must be <= pool_size + 1")
        if self.expected_pulses < 1:
            raise ValueError("rate x duration yields fewer than one pulse")
        if self.expected_pulses > self.max_pulses:
            raise ValueError(
                f"rate x duration (~{int(self.expected_pulses)} pulses) exceeds max_pulses ({self.max_pulses})"
            )
        return self

    @property
    def target_average_rate(self) -> float:
        if self.pattern == "ramp":
            return ((self.ramp_start_rate or 0.0) + self.rate) / 2.0
        return self.rate

    @property
    def expected_pulses(self) -> float:
        return self.target_average_rate * self.duration_ms / 1000.0


class ExperimentCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field("Untitled experiment", min_length=1, max_length=120)
    description: Optional[str] = Field(None, max_length=2000)
    scenario_id: Optional[str] = Field(None, pattern=r"^[a-z0-9_\-]{1,64}$")
    execution_mode: ExecutionMode = ExecutionMode.qnx
    config: Optional[ExperimentConfig] = Field(
        None, description="Engine parameters. If omitted, the scenario's preset configuration is used."
    )


class ExperimentSummaryMetrics(BaseModel):
    attempted: Optional[int] = None
    sent_ok: Optional[int] = None
    received: Optional[int] = None
    send_failed: Optional[int] = None
    delivery_ratio: Optional[float] = Field(None, description="received / sent OK (accepted pulses).")
    end_to_end_ratio: Optional[float] = Field(None, description="received / attempted (all send attempts).")
    target_average_rate: Optional[float] = None
    send_rate: Optional[float] = Field(None, description="Engine send_rate: sent OK / actual send window.")
    overall_send_rate: Optional[float] = Field(
        None, description="sent OK / configured send window; None when the run ended early.")
    stop_reason: Optional[str] = Field(
        None, description="Engine safety stop reason, or pulse_cap_reached; None for a full run.")
    latency_p50_us: Optional[float] = None
    latency_p99_us: Optional[float] = None
    deadline_violations: Optional[int] = None


class ExperimentRecord(BaseModel):
    id: str
    name: str
    description: Optional[str] = None
    scenario_id: Optional[str] = None
    status: ExperimentStatus
    execution_mode: ExecutionMode
    data_source: DataSource
    config: ExperimentConfig
    created_at: datetime
    updated_at: datetime
    started_at: Optional[datetime] = None
    finished_at: Optional[datetime] = None
    error: Optional[ErrorBody] = None
    warnings: list[str] = []
    environment: Optional[dict[str, Any]] = None
    engine_version: Optional[str] = None
    engine_exit_code: Optional[int] = None
    engine_status: Optional[str] = None
    has_result: bool = False
    summary: Optional[ExperimentSummaryMetrics] = None
    remote: Optional[dict[str, Any]] = None
