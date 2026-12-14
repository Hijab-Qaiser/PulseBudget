"""Schema for the native engine's result document
(``pulsebudget.engine.result`` version 1). Unknown fields are preserved so
newer minor additions do not break ingestion."""

from __future__ import annotations

from typing import Any, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator

SUPPORTED_SCHEMA = "pulsebudget.engine.result"
SUPPORTED_SCHEMA_VERSION = 1


class _Open(BaseModel):
    model_config = ConfigDict(extra="allow")


class LatencyNs(_Open):
    count: int = Field(..., ge=0)
    min: Optional[float] = None
    max: Optional[float] = None
    mean: Optional[float] = None
    stddev: Optional[float] = None
    p50: Optional[float] = None
    p90: Optional[float] = None
    p95: Optional[float] = None
    p99: Optional[float] = None
    p999: Optional[float] = None


class Counts(_Open):
    attempted: int = Field(..., ge=0)
    sent_ok: int = Field(..., ge=0)
    send_failed: int = Field(..., ge=0)
    received: int = Field(..., ge=0)
    not_observed_before_drain_timeout: int = Field(..., ge=0)
    duplicates: int = 0
    unknown_sequence: int = 0
    unexpected_pulse_code: int = 0
    received_despite_send_error: int = 0
    receive_timeouts: int = 0
    capacity: int = 0
    pulse_cap_reached: bool = False
    safety_stop: Optional[str] = None


class ErrnoCount(_Open):
    errno: int
    name: str
    message: Optional[str] = None
    count: int = Field(..., ge=0)


class Throughput(_Open):
    target_average_rate: float
    attempt_rate: Optional[float] = None
    send_rate: Optional[float] = None
    receive_rate: Optional[float] = None
    delivery_ratio: Optional[float] = None


class Deadline(_Open):
    threshold_ns: int
    violations: int = Field(..., ge=0)
    violation_ratio: Optional[float] = None
    unobserved_pulses_excluded: int = 0


class Outstanding(_Open):
    peak_observed: int = Field(..., ge=0)
    definition: Optional[str] = None


class IntervalRow(_Open):
    index: int
    start_offset_ns: int
    attempted: int
    sent_ok: int
    send_failed: int
    eagain: int = 0
    received: int
    deadline_violations: int = 0
    peak_outstanding: int = 0
    latency_p50_ns: Optional[float] = None
    latency_p99_ns: Optional[float] = None
    latency_max_ns: Optional[float] = None


class Samples(_Open):
    stride: int = 1
    fields: str = ""
    rows: list[list[int]] = []


class Histogram(_Open):
    unit: str = "ns"
    upper_bounds_ns: list[Optional[int]] = []
    counts: list[int] = []


class EngineError(_Open):
    stage: str
    errno: int = 0
    errno_name: Optional[str] = None
    message: str = ""


class EngineResult(_Open):
    schema_: str = Field(..., alias="schema")
    schema_version: int
    engine_version: str
    data_source: str
    run_id: str
    status: str
    error: Optional[EngineError] = None
    config: dict[str, Any]
    environment: dict[str, Any]
    channel: dict[str, Any] = {}
    timing: dict[str, Any] = {}
    counts: Counts
    send_errors: list[ErrnoCount] = []
    receive_errors: list[ErrnoCount] = []
    throughput: Throughput
    latency_ns: LatencyNs
    deadline: Deadline
    outstanding: Outstanding
    pacing: dict[str, Any] = {}
    histogram: Histogram = Histogram()
    intervals: list[IntervalRow] = []
    samples: Samples = Samples()
    threads: dict[str, Any] = {}
    warnings: list[str] = []
    measurement_notes: list[str] = []

    model_config = ConfigDict(extra="allow", populate_by_name=True)

    @field_validator("schema_")
    @classmethod
    def _schema(cls, v: str) -> str:
        if v != SUPPORTED_SCHEMA:
            raise ValueError(f"unsupported result schema '{v}'")
        return v

    @field_validator("schema_version")
    @classmethod
    def _version(cls, v: int) -> int:
        if v != SUPPORTED_SCHEMA_VERSION:
            raise ValueError(f"unsupported result schema_version {v} (expected {SUPPORTED_SCHEMA_VERSION})")
        return v

    @field_validator("status")
    @classmethod
    def _status(cls, v: str) -> str:
        if v not in ("completed", "cancelled", "error"):
            raise ValueError(f"unknown engine status '{v}'")
        return v
