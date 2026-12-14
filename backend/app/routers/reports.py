from __future__ import annotations

from typing import Literal, Optional

from fastapi import APIRouter, Depends, Query
from fastapi.responses import HTMLResponse, JSONResponse, Response

from ..models.common import ErrorResponse
from ..services.advisor import advise
from ..services.container import Services, get_services
from ..services.reports import csv_report, html_report, json_report

router = APIRouter(prefix="/api/reports", tags=["reports"])


@router.get(
    "/{exp_id}",
    responses={
        200: {"content": {"application/json": {}, "text/csv": {}, "text/html": {}},
              "description": "Report in the requested format"},
        404: {"model": ErrorResponse},
    },
    summary="Export a report (JSON, CSV or HTML)",
)
async def export_report(
    exp_id: str,
    format: Literal["json", "csv", "html"] = Query("json"),
    table: Literal["summary", "intervals", "samples"] = Query("summary", description="CSV only"),
    download: bool = Query(False, description="Send Content-Disposition: attachment"),
    svc: Services = Depends(get_services),
) -> Response:
    record = svc.store.get(exp_id)
    result = svc.store.get_result(exp_id)
    metrics = svc.metrics_for(record) if result is not None else None
    advisor = advise(record, metrics, svc.settings, history=svc.history()) if metrics is not None else None
    disp: Optional[dict[str, str]] = None

    def attach(ext: str) -> dict[str, str]:
        suffix = f"-{table}" if ext == "csv" else ""
        return {"Content-Disposition": f'attachment; filename="pulsebudget-{exp_id}{suffix}.{ext}"'}

    if format == "json":
        disp = attach("json") if download else None
        events = svc.broker.history(exp_id) or svc.store.get_events(exp_id)
        return JSONResponse(json_report(record, metrics, advisor, result, events), headers=disp)
    if format == "csv":
        disp = attach("csv") if download else None
        return Response(csv_report(table, record, metrics, result), media_type="text/csv; charset=utf-8",
                        headers=disp)
    disp = attach("html") if download else None
    return HTMLResponse(html_report(record, metrics, advisor, result), headers=disp)
