"""PulseBudget backend - FastAPI application factory.

Run (from backend/):  python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
"""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from typing import Optional

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from .config import Settings, get_settings
from .routers import compare, health, qnx, reports, scenarios, tests
from .services.container import Services, build_services
from .utils.errors import AppError

log = logging.getLogger("pulsebudget")

DESCRIPTION = """
PulseBudget: QNX pulse stress-testing, latency analysis and configuration advice.

* Real measurements come from the native engine (`data_source = qnx_native_engine`) running on a QNX guest.
* Synthetic previews (`data_source = synthetic`) are simulated, disabled by default, and never QNX measurements.
* QEMU measurements are environment-specific and do not establish physical-hardware real-time guarantees.

All errors use the shape `{"error": {"code", "message", "details"}}`.
"""


def _error(status: int, code: str, message: str, details=None) -> JSONResponse:
    return JSONResponse(status_code=status, content={"error": {"code": code, "message": message, "details": details}})


def create_app(settings: Optional[Settings] = None, services: Optional[Services] = None) -> FastAPI:
    settings = settings or get_settings()
    services = services or build_services(settings)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        n = services.recover_interrupted()
        if n:
            log.warning("marked %d interrupted experiment(s) as failed", n)
        n = services.reconcile_results()
        if n:
            log.info("updated %d stored experiment record(s) from their results", n)
        yield
        await services.runner.shutdown()

    app = FastAPI(title="PulseBudget API", version=settings.api_version, description=DESCRIPTION,
                  lifespan=lifespan)
    app.state.services = services

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "DELETE"],
        allow_headers=["Content-Type", "Last-Event-ID"],
    )

    @app.exception_handler(AppError)
    async def _app_error(_: Request, exc: AppError) -> JSONResponse:
        return _error(exc.status_code, exc.code, exc.message, exc.details)

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, exc: RequestValidationError) -> JSONResponse:
        details = [{"loc": list(e.get("loc", [])), "msg": e.get("msg"), "type": e.get("type")} for e in exc.errors()]
        return _error(422, "validation_error", "request validation failed", details)

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        return _error(exc.status_code, "http_error", str(exc.detail))

    @app.exception_handler(Exception)
    async def _unhandled(_: Request, exc: Exception) -> JSONResponse:
        log.exception("unhandled error")
        return _error(500, "internal_error", "internal server error")

    for r in (health.router, qnx.router, tests.router, compare.router, scenarios.router, reports.router):
        app.include_router(r)
    return app


def __getattr__(name: str):
    # Lazily build the default application so importing app.main in tests
    # does not touch the real data directory.
    if name == "app":
        global app
        app = create_app()
        return app
    raise AttributeError(name)
