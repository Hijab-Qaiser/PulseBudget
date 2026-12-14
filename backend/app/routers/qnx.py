from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from ..models.analysis import DeployResult, QnxInfo, QnxStatus
from ..models.common import ErrorResponse
from ..services.container import Services, get_services
from ..services.ssh_service import SshError
from ..utils.errors import AppError, conflict

router = APIRouter(prefix="/api/qnx", tags=["qnx"])

_ERRORS = {502: {"model": ErrorResponse, "description": "QNX guest unreachable or SSH failure"}}


def _ssh_to_app(err: SshError) -> AppError:
    status = 503 if err.code == "not_configured" else 502
    return AppError(status, err.code, err.message, {"hint": err.hint})


@router.get("/status", response_model=QnxStatus, summary="Real QNX connectivity check")
async def qnx_status(svc: Services = Depends(get_services)) -> QnxStatus:
    """Connects over SSH (with host-key verification) and reports each step.
    Always returns 200 with diagnostics; check the boolean fields."""
    return await svc.ssh.status()


@router.get("/info", response_model=QnxInfo, responses=_ERRORS, summary="Guest environment details")
async def qnx_info(svc: Services = Depends(get_services)) -> QnxInfo:
    try:
        return await svc.ssh.info()
    except SshError as err:
        raise _ssh_to_app(err) from err


@router.post("/deploy", response_model=DeployResult, responses=_ERRORS, summary="Upload the native engine")
async def qnx_deploy(force: bool = Query(False, description="Upload even if the remote checksum matches"),
                     svc: Services = Depends(get_services)) -> DeployResult:
    if svc.runner.active_id is not None:
        raise conflict("experiment_active", "cannot deploy while an experiment is active",
                       {"active_experiment_id": svc.runner.active_id})
    try:
        conn = await svc.ssh.connect()
        try:
            return await svc.ssh.deploy(conn, force=force)
        finally:
            conn.close()
    except SshError as err:
        raise _ssh_to_app(err) from err
