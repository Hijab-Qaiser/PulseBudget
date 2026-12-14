"""Experiment lifecycle: queued -> running -> completed | safety_stopped | failed | cancelled.

Only one experiment may be active (queued or running) at a time; further
submissions are rejected with HTTP 409 rather than queued, so stress tests
can never run concurrently or pile up.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any, Optional

from ..config import Settings
from ..models.common import DataSource, ErrorBody, ExecutionMode, ExperimentStatus
from ..models.experiment import ExperimentConfig, ExperimentCreate, ExperimentRecord, ExperimentSummaryMetrics
from ..utils.errors import AppError, conflict
from ..utils.ids import new_experiment_id
from ..utils.timeutil import utcnow
from .events import EventBroker
from .executors import ExecutionOutcome, Executor
from .metrics import end_to_end_ratio, overall_send_rate, stop_reason
from .scenarios import get_scenario
from .storage import ExperimentStore
from .validation import enforce_limits

log = logging.getLogger("pulsebudget.runner")


def summarize_result(result: dict[str, Any]) -> ExperimentSummaryMetrics:
    counts = result.get("counts", {})
    thr = result.get("throughput", {})
    lat = result.get("latency_ns", {})

    def us(v: Optional[float]) -> Optional[float]:
        return None if v is None else round(v / 1000.0, 3)

    return ExperimentSummaryMetrics(
        attempted=counts.get("attempted"),
        sent_ok=counts.get("sent_ok"),
        received=counts.get("received"),
        send_failed=counts.get("send_failed"),
        delivery_ratio=thr.get("delivery_ratio"),
        end_to_end_ratio=end_to_end_ratio(result),
        target_average_rate=thr.get("target_average_rate"),
        send_rate=thr.get("send_rate"),
        overall_send_rate=overall_send_rate(result),
        stop_reason=stop_reason(result),
        latency_p50_us=us(lat.get("p50")),
        latency_p99_us=us(lat.get("p99")),
        deadline_violations=result.get("deadline", {}).get("violations"),
    )


class ExperimentRunner:
    def __init__(self, settings: Settings, store: ExperimentStore, broker: EventBroker,
                 qnx_executor: Executor, synthetic_executor: Executor):
        self.settings = settings
        self.store = store
        self.broker = broker
        self.executors = {ExecutionMode.qnx: qnx_executor, ExecutionMode.synthetic_preview: synthetic_executor}
        self._lock = asyncio.Lock()
        self._active_id: Optional[str] = None
        self._cancel: Optional[asyncio.Event] = None
        self._task: Optional[asyncio.Task] = None

    @property
    def active_id(self) -> Optional[str]:
        return self._active_id

    # -- submission ------------------------------------------------------
    def _resolve_config(self, req: ExperimentCreate) -> ExperimentConfig:
        if req.config is not None:
            return req.config
        if req.scenario_id:
            return get_scenario(req.scenario_id).config.model_copy()
        raise AppError(422, "missing_config", "provide either 'config' or a 'scenario_id'")

    async def submit(self, req: ExperimentCreate) -> ExperimentRecord:
        if req.scenario_id:
            get_scenario(req.scenario_id)  # 404 for unknown scenario
        cfg = self._resolve_config(req)
        enforce_limits(cfg, self.settings)
        if req.execution_mode == ExecutionMode.synthetic_preview and not self.settings.enable_synthetic_preview:
            raise AppError(403, "synthetic_disabled",
                           "synthetic preview mode is disabled (set PB_ENABLE_SYNTHETIC_PREVIEW=true to enable)")

        async with self._lock:
            if self._active_id is not None:
                raise conflict("experiment_active", "another experiment is already queued or running",
                               {"active_experiment_id": self._active_id})
            now = utcnow()
            record = ExperimentRecord(
                id=new_experiment_id(), name=req.name, description=req.description, scenario_id=req.scenario_id,
                status=ExperimentStatus.queued, execution_mode=req.execution_mode,
                data_source=(DataSource.synthetic if req.execution_mode == ExecutionMode.synthetic_preview
                             else DataSource.qnx_native_engine),
                config=cfg, created_at=now, updated_at=now,
            )
            self.store.save(record)
            self.broker.open(record.id)
            self.broker.publish(record.id, "state", {"status": "queued"})
            self._active_id = record.id
            self._cancel = asyncio.Event()
            self._task = asyncio.create_task(self._run(record, self._cancel))
        return record

    async def cancel(self, exp_id: str) -> ExperimentRecord:
        record = self.store.get(exp_id)
        if exp_id != self._active_id:
            if record.status.is_terminal:
                raise conflict("not_cancellable", f"experiment is already {record.status.value}")
            raise conflict("not_active", "experiment is not the active experiment")
        assert self._cancel is not None
        self._cancel.set()
        self.broker.publish(exp_id, "log", {"message": "cancellation requested"})
        return record

    async def wait_idle(self, timeout: float = 30.0) -> None:
        task = self._task
        if task is not None:
            await asyncio.wait_for(asyncio.shield(task), timeout=timeout)

    async def shutdown(self) -> None:
        if self._cancel is not None:
            self._cancel.set()
        if self._task is not None:
            try:
                # Must exceed the executor's worst-case stop path (TERM grace + KILL + stream collection).
                await asyncio.wait_for(asyncio.shield(self._task), timeout=self.settings.cancel_grace_s + 60)
            except (asyncio.TimeoutError, TimeoutError):
                self._task.cancel()

    # -- execution -------------------------------------------------------
    def _set_status(self, record: ExperimentRecord, status: ExperimentStatus, **extra: Any) -> None:
        record.status = status
        record.updated_at = utcnow()
        for k, v in extra.items():
            setattr(record, k, v)
        self.store.save(record)
        self.broker.publish(record.id, "state", {"status": status.value})

    async def _run(self, record: ExperimentRecord, cancel: asyncio.Event) -> None:
        exp_id = record.id
        try:
            self._set_status(record, ExperimentStatus.running, started_at=utcnow())
            executor = self.executors[record.execution_mode]

            def emit(event_type: str, data: dict) -> None:
                self.broker.publish(exp_id, event_type, data)

            try:
                outcome = await executor.run(exp_id, record.config, emit, cancel)
            except asyncio.CancelledError:
                outcome = ExecutionOutcome(cancelled=True, error=ErrorBody(code="aborted", message="runner aborted"))
            except Exception as exc:  # noqa: BLE001 - surfaced as a failed experiment
                log.exception("executor crashed")
                outcome = ExecutionOutcome(error=ErrorBody(code="internal_error", message=f"{type(exc).__name__}: {exc}"))
            self._finish(record, outcome)
        except Exception:  # noqa: BLE001
            log.exception("runner failure for %s", exp_id)
            try:
                self._set_status(record, ExperimentStatus.failed, finished_at=utcnow(),
                                 error=ErrorBody(code="internal_error", message="runner failure"))
            except Exception:  # noqa: BLE001
                pass
        finally:
            try:
                self.broker.close(exp_id)
                self.store.save_events(exp_id, self.broker.history(exp_id))
                # Persisted: replay/SSE now read from disk, so free the in-memory copy.
                self.broker.forget(exp_id)
            except Exception:  # noqa: BLE001
                log.exception("could not persist events for %s", exp_id)
            async with self._lock:
                if self._active_id == exp_id:
                    self._active_id = None
                    self._cancel = None
                    self._task = None

    def _finish(self, record: ExperimentRecord, outcome: ExecutionOutcome) -> None:
        record.engine_exit_code = outcome.exit_code
        record.remote = outcome.remote or None
        record.warnings = list(outcome.warnings)
        if outcome.stderr_tail:
            record.warnings.append("engine stderr: " + " | ".join(outcome.stderr_tail[-5:]))
        result = outcome.result
        if result is not None:
            self.store.save_result(record.id, result)
            record.has_result = True
            record.environment = result.get("environment")
            record.engine_version = result.get("engine_version")
            record.engine_status = result.get("status")
            record.summary = summarize_result(result)
            record.warnings.extend(result.get("warnings", []))
            self.broker.publish(record.id, "result", record.summary.model_dump())

        if outcome.cancelled:
            status = ExperimentStatus.cancelled
        elif outcome.error is not None:
            status = ExperimentStatus.failed
            record.error = outcome.error
        elif result is not None and result.get("status") == "error":
            status = ExperimentStatus.failed
            err = result.get("error") or {}
            record.error = ErrorBody(code="engine_error", message=f"{err.get('stage')}: {err.get('message')}",
                                     details=err)
        elif result is not None and stop_reason(result):
            # A result exists, but the engine's safety mechanism (or the pulse cap) cut the send window short.
            status = ExperimentStatus.safety_stopped
        elif result is not None:
            status = ExperimentStatus.completed
        else:
            status = ExperimentStatus.failed
            record.error = ErrorBody(code="no_result", message="experiment produced no result")
        if record.error is not None:
            self.broker.publish(record.id, "error", record.error.model_dump())
        self._set_status(record, status, finished_at=utcnow())
