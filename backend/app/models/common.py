from __future__ import annotations

from enum import Enum
from typing import Any, Generic, Optional, TypeVar

from pydantic import BaseModel, Field

T = TypeVar("T")


class ExperimentStatus(str, Enum):
    queued = "queued"
    running = "running"
    completed = "completed"
    # The engine finished and produced a result, but its safety mechanism ended
    # the send window early (max_outstanding_limit, consecutive_eagain_limit,
    # receiver_exited) or the per-run pulse cap was hit. Not a normal completion.
    safety_stopped = "safety_stopped"
    failed = "failed"
    cancelled = "cancelled"

    @property
    def is_terminal(self) -> bool:
        return self in (ExperimentStatus.completed, ExperimentStatus.safety_stopped, ExperimentStatus.failed,
                        ExperimentStatus.cancelled)


class ExecutionMode(str, Enum):
    qnx = "qnx"  # real native engine on the QNX guest over SSH
    synthetic_preview = "synthetic_preview"  # simulated, for offline UI work only


class DataSource(str, Enum):
    qnx_native_engine = "qnx_native_engine"  # genuine guest-side measurement
    synthetic = "synthetic"  # simulated; never a QNX measurement


class ErrorBody(BaseModel):
    code: str
    message: str
    details: Optional[Any] = None


class ErrorResponse(BaseModel):
    error: ErrorBody


class ItemList(BaseModel, Generic[T]):
    items: list[T]
    total: int = Field(..., ge=0)
