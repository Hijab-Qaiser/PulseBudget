"""Service wiring. Built once per application instance (see ``main.create_app``)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Optional

from fastapi import Request

from ..config import Settings
from ..models.analysis import MetricsResponse
from ..models.common import ExperimentStatus
from ..models.experiment import ExperimentRecord
from ..utils.errors import AppError
from ..utils.timeutil import utcnow
from ..models.common import ErrorBody
from .events import EventBroker
from .executors import Executor, QnxEngineExecutor, SyntheticExecutor
from .metrics import build_metrics, stop_reason
from .runner import ExperimentRunner, summarize_result
from .ssh_service import Connector, QnxSshService
from .storage import ExperimentStore


@dataclass
class Services:
    settings: Settings
    store: ExperimentStore
    broker: EventBroker
    ssh: QnxSshService
    runner: ExperimentRunner

    # -- helpers shared by routers ----------------------------------------
    def metrics_for(self, record: ExperimentRecord) -> MetricsResponse:
        result = self.store.get_result(record.id)
        if result is None:
            raise AppError(409, "no_result", f"experiment {record.id} has no result (status {record.status.value})")
        return build_metrics(record, result)

    def history(self) -> list[tuple[ExperimentRecord, MetricsResponse]]:
        out = []
        for rec in self.store.list():
            if rec.status in (ExperimentStatus.completed, ExperimentStatus.safety_stopped) and rec.has_result:
                try:
                    out.append((rec, self.metrics_for(rec)))
                except Exception:  # noqa: BLE001 - skip unreadable results
                    continue
        return out

    def reconcile_results(self) -> int:
        """Bring records written by earlier backend versions up to date from
        their stored engine result (never modified): fill the summary fields
        added since (end-to-end ratio, target / overall rates, stop reason) and
        reclassify a run the engine's safety mechanism ended early from
        ``completed`` to ``safety_stopped``. Returns the number of records
        rewritten."""
        n = 0
        for rec in self.store.list():
            if not rec.has_result:
                continue
            try:
                result = self.store.get_result(rec.id)
                if result is None:
                    continue
                summary = summarize_result(result)
            except Exception:  # noqa: BLE001 - an unreadable result leaves its record as it was
                continue
            status = rec.status
            if status == ExperimentStatus.completed and stop_reason(result):
                status = ExperimentStatus.safety_stopped
            if summary == rec.summary and status == rec.status:
                continue
            rec.summary = summary
            rec.status = status
            self.store.save(rec)
            n += 1
        return n

    def recover_interrupted(self) -> int:
        """Experiments left queued/running by a previous backend process can
        no longer be observed; mark them failed so the state is truthful."""
        n = 0
        for rec in self.store.list():
            if not rec.status.is_terminal:
                rec.status = ExperimentStatus.failed
                rec.error = ErrorBody(code="interrupted",
                                      message="backend restarted while the experiment was active; the remote engine "
                                              "may have completed but its result was not collected")
                rec.updated_at = utcnow()
                rec.finished_at = rec.finished_at or utcnow()
                self.store.save(rec)
                n += 1
        return n


def build_services(settings: Settings, ssh_connector: Optional[Connector] = None,
                   qnx_executor: Optional[Executor] = None,
                   synthetic_executor: Optional[Executor] = None) -> Services:
    store = ExperimentStore(settings.experiments_dir)
    broker = EventBroker()
    ssh = QnxSshService(settings, connector=ssh_connector)
    runner = ExperimentRunner(
        settings, store, broker,
        qnx_executor=qnx_executor or QnxEngineExecutor(settings, ssh),
        synthetic_executor=synthetic_executor or SyntheticExecutor(settings),
    )
    return Services(settings=settings, store=store, broker=broker, ssh=ssh, runner=runner)


def get_services(request: Request) -> Services:
    return request.app.state.services
