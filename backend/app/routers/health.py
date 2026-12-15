from __future__ import annotations

from fastapi import APIRouter, Depends

from ..models.analysis import HealthResponse
from ..services.container import Services, get_services
from ..utils.timeutil import utcnow

router = APIRouter(prefix="/api", tags=["health"])


@router.get("/health", response_model=HealthResponse, summary="Backend health")
async def health(svc: Services = Depends(get_services)) -> HealthResponse:
    writable = svc.store.is_writable()
    startup = None
    status_file = svc.settings.startup_status_file
    if status_file is not None:
        try:
            startup = status_file.read_text(encoding="utf-8").strip().splitlines()[0][:200] or None
        except (OSError, IndexError):
            startup = None
    return HealthResponse(
        status="ok" if writable else "degraded",
        app=svc.settings.app_name,
        version=svc.settings.api_version,
        time=utcnow(),
        data_dir_writable=writable,
        qnx_configured=svc.settings.qnx_configured,
        local_engine_built=svc.settings.local_engine_path.is_file(),
        synthetic_preview_enabled=svc.settings.enable_synthetic_preview,
        active_experiment_id=svc.runner.active_id,
        environment_note=svc.settings.environment_note,
        startup_status=startup,
    )
