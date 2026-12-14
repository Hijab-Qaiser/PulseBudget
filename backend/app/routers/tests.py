"""Experiment endpoints (``/api/tests``)."""

from __future__ import annotations

import asyncio
import json
from typing import AsyncIterator, Optional

from fastapi import APIRouter, Depends, Header, Query, Request, Response
from fastapi.responses import StreamingResponse

from ..models.analysis import AdvisorReport, MetricsResponse, ReplayResponse
from ..models.common import ErrorResponse, ExperimentStatus, ItemList
from ..models.experiment import ExperimentCreate, ExperimentRecord
from ..services.advisor import advise
from ..services.container import Services, get_services
from ..services.events import TERMINAL_EVENT
from ..utils.errors import conflict

router = APIRouter(prefix="/api/tests", tags=["experiments"])

_ERR = {
    404: {"model": ErrorResponse, "description": "Experiment not found"},
    409: {"model": ErrorResponse, "description": "State conflict"},
}


@router.post("", status_code=201, response_model=ExperimentRecord, responses=_ERR,
             summary="Start an experiment")
async def create_experiment(req: ExperimentCreate, svc: Services = Depends(get_services)) -> ExperimentRecord:
    """Validates the configuration, creates the experiment in state `queued`
    and starts it in the background. Only one experiment may be active;
    otherwise 409 `experiment_active` is returned."""
    return await svc.runner.submit(req)


@router.get("", response_model=ItemList[ExperimentRecord], summary="List experiments (configuration history)")
async def list_experiments(
    status: Optional[ExperimentStatus] = Query(None),
    scenario_id: Optional[str] = Query(None, pattern=r"^[a-z0-9_\-]{1,64}$"),
    limit: int = Query(100, ge=1, le=1000),
    offset: int = Query(0, ge=0),
    svc: Services = Depends(get_services),
) -> ItemList[ExperimentRecord]:
    records = svc.store.list()
    if status is not None:
        records = [r for r in records if r.status == status]
    if scenario_id is not None:
        records = [r for r in records if r.scenario_id == scenario_id]
    return ItemList[ExperimentRecord](items=records[offset:offset + limit], total=len(records))


@router.get("/{exp_id}", response_model=ExperimentRecord, responses=_ERR, summary="Experiment details")
async def get_experiment(exp_id: str, svc: Services = Depends(get_services)) -> ExperimentRecord:
    return svc.store.get(exp_id)


@router.get("/{exp_id}/metrics", response_model=MetricsResponse, responses=_ERR, summary="Measured results")
async def get_metrics(exp_id: str, svc: Services = Depends(get_services)) -> MetricsResponse:
    return svc.metrics_for(svc.store.get(exp_id))


def _sse(event: dict) -> str:
    return f"id: {event['seq']}\nevent: {event['type']}\ndata: {json.dumps(event, separators=(',', ':'))}\n\n"


async def _event_stream(request: Request, svc: Services, exp_id: str, after: int) -> AsyncIterator[str]:
    broker = svc.broker
    yield "retry: 3000\n\n"
    if broker.is_live(exp_id):
        q = broker.subscribe(exp_id)  # subscribe before reading history: no gap
        try:
            sent = after
            for ev in broker.history(exp_id):
                if ev["seq"] > sent:
                    yield _sse(ev)
                    sent = ev["seq"]
                    if ev["type"] == TERMINAL_EVENT:
                        return
            while True:
                if await request.is_disconnected():
                    return
                try:
                    ev = await asyncio.wait_for(q.get(), timeout=15.0)
                except (asyncio.TimeoutError, TimeoutError):
                    yield ": keepalive\n\n"
                    continue
                if ev["seq"] <= sent:
                    continue
                yield _sse(ev)
                sent = ev["seq"]
                if ev["type"] == TERMINAL_EVENT:
                    return
        finally:
            broker.unsubscribe(exp_id, q)
    else:
        events = broker.history(exp_id) or svc.store.get_events(exp_id)
        last = after
        for ev in events:
            if ev["seq"] > after:
                yield _sse(ev)
            last = max(last, ev["seq"])
        if not events or events[-1]["type"] != TERMINAL_EVENT:
            yield _sse({"seq": last + 1, "time": None, "offset_ms": None, "type": TERMINAL_EVENT, "data": {}})


@router.get("/{exp_id}/events", responses={**_ERR, 200: {"content": {"text/event-stream": {}},
                                                         "description": "Server-Sent Events stream"}},
            summary="Stream experiment progress (SSE)")
async def stream_events(exp_id: str, request: Request,
                        last_event_id: Optional[str] = Header(None, alias="Last-Event-ID"),
                        svc: Services = Depends(get_services)) -> StreamingResponse:
    """Event types: `state`, `log`, `engine_started`, `progress`,
    `engine_finished`, `engine_error`, `result`, `error`, `end`. Each SSE
    `data` field is a JSON object `{seq, time, offset_ms, type, data}`. The
    stream replays recorded events (after `Last-Event-ID`) and ends with `end`."""
    svc.store.get(exp_id)  # 404 if unknown
    after = int(last_event_id) if last_event_id and last_event_id.isdigit() else 0
    return StreamingResponse(_event_stream(request, svc, exp_id, after), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.post("/{exp_id}/cancel", response_model=ExperimentRecord, responses=_ERR, status_code=202,
             summary="Cancel the active experiment")
async def cancel_experiment(exp_id: str, svc: Services = Depends(get_services)) -> ExperimentRecord:
    """Requests cancellation. The remote engine receives SIGTERM, stops
    sending, drains briefly and still returns partial results. Final state
    `cancelled` is reported via the event stream / experiment details."""
    return await svc.runner.cancel(exp_id)


@router.get("/{exp_id}/advisor", response_model=AdvisorReport, responses=_ERR, summary="Recommendations")
async def get_advisor(exp_id: str, svc: Services = Depends(get_services)) -> AdvisorReport:
    record = svc.store.get(exp_id)
    metrics = svc.metrics_for(record)
    return advise(record, metrics, svc.settings, history=svc.history())


@router.get("/{exp_id}/replay", response_model=ReplayResponse, responses=_ERR, summary="Recorded timeline")
async def get_replay(exp_id: str, svc: Services = Depends(get_services)) -> ReplayResponse:
    record = svc.store.get(exp_id)
    result = svc.store.get_result(exp_id) or {}
    events = svc.broker.history(exp_id) or svc.store.get_events(exp_id)
    return ReplayResponse(
        experiment_id=exp_id, data_source=record.data_source, status=record.status,
        interval_ms=record.config.interval_ms, send_window_ms=record.config.duration_ms,
        frames=result.get("intervals", []), samples=result.get("samples", {"stride": 1, "fields": "", "rows": []}),
        events=events,
    )


@router.delete("/{exp_id}", status_code=204, responses=_ERR, summary="Delete a saved experiment")
async def delete_experiment(exp_id: str, svc: Services = Depends(get_services)) -> Response:
    svc.store.get(exp_id)
    if svc.runner.active_id == exp_id:
        raise conflict("experiment_active", "cancel the experiment before deleting it")
    svc.store.delete(exp_id)
    svc.broker.forget(exp_id)
    return Response(status_code=204)
