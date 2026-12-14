from __future__ import annotations

from fastapi import APIRouter, Depends

from ..models.analysis import CompareRequest, ComparisonReport
from ..models.common import ErrorResponse
from ..services.comparison import compare
from ..services.container import Services, get_services
from ..utils.errors import AppError
from ..utils.ids import is_valid_experiment_id

router = APIRouter(prefix="/api", tags=["comparison"])


@router.post("/compare", response_model=ComparisonReport,
             responses={404: {"model": ErrorResponse}, 409: {"model": ErrorResponse}, 422: {"model": ErrorResponse}},
             summary="Compare experiments")
async def compare_experiments(req: CompareRequest, svc: Services = Depends(get_services)) -> ComparisonReport:
    """Compares each candidate against the baseline. Experiments must have
    results. Warnings flag differing environments, data sources or
    configurations that make results not directly comparable."""
    ids = [req.baseline_id, *req.candidate_ids]
    for i in ids:
        if not is_valid_experiment_id(i):
            raise AppError(422, "invalid_id", f"invalid experiment id '{i}'")
    if req.baseline_id in req.candidate_ids:
        raise AppError(422, "invalid_request", "baseline must not also be a candidate")
    if len(set(req.candidate_ids)) != len(req.candidate_ids):
        raise AppError(422, "invalid_request", "candidate ids must be unique")
    loaded = []
    for i in ids:
        rec = svc.store.get(i)
        loaded.append((rec, svc.metrics_for(rec)))
    return compare(loaded[0], loaded[1:], req.tolerance_pct)
