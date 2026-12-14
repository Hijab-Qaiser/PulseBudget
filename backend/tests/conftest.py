"""Shared fixtures. All engine results used here are SYNTHETIC or host-shim
contract fixtures; none are QNX measurements."""

from __future__ import annotations

import asyncio
import copy
import json
import time
from pathlib import Path
from typing import Any, Optional

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.models.experiment import ExperimentConfig
from app.services.container import build_services
from app.services.executors import ExecutionOutcome
from app.services.synthetic import generate_synthetic_result

FIXTURES = Path(__file__).parent / "fixtures" / "contract"


def load_fixture(name: str) -> dict[str, Any]:
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return Settings(
        _env_file=None,
        data_dir=tmp_path / "data",
        qnx_host=None,
        qnx_user=None,
        enable_synthetic_preview=True,
        synthetic_time_scale=0.01,
        local_engine_path=tmp_path / "engine.bin",
    )


class FakeExecutor:
    """Executor double. Returns a preset result (synthetic by default),
    optionally waiting for cancellation first."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, ExperimentConfig]] = []
        self.block_until_cancel = False
        self.result_override: Optional[dict[str, Any]] = None
        self.error: Optional[Exception] = None
        self.outcome_override: Optional[ExecutionOutcome] = None

    async def run(self, run_id, cfg, emit, cancel):
        self.calls.append((run_id, cfg))
        emit("log", {"message": "fake executor"})
        emit("progress", {"elapsed_ms": 1, "attempted": 1, "sent_ok": 1, "received": 1})
        if self.error:
            raise self.error
        if self.outcome_override:
            return self.outcome_override
        if self.block_until_cancel:
            await asyncio.wait_for(cancel.wait(), timeout=10)
            res = generate_synthetic_result(run_id, cfg, cancelled_fraction=0.5)
            return ExecutionOutcome(result=res, cancelled=True, exit_code=4)
        res = copy.deepcopy(self.result_override) if self.result_override else generate_synthetic_result(run_id, cfg)
        res["run_id"] = run_id
        return ExecutionOutcome(result=res, exit_code=0)


@pytest.fixture
def fake_executor() -> FakeExecutor:
    return FakeExecutor()


@pytest.fixture
def client(settings: Settings, fake_executor: FakeExecutor):
    services = build_services(settings, qnx_executor=fake_executor)
    app = create_app(settings, services=services)
    with TestClient(app) as c:
        c.services = services  # type: ignore[attr-defined]
        yield c


def wait_terminal(client: TestClient, exp_id: str, timeout: float = 10.0) -> dict[str, Any]:
    deadline = time.time() + timeout
    while time.time() < deadline:
        body = client.get(f"/api/tests/{exp_id}").json()
        if body["status"] in ("completed", "safety_stopped", "failed", "cancelled"):
            # wait for the runner to release the active slot
            while client.get("/api/health").json()["active_experiment_id"] == exp_id and time.time() < deadline:
                time.sleep(0.02)
            return body
        time.sleep(0.02)
    raise AssertionError(f"experiment {exp_id} did not finish")


SMALL_CONFIG = {"pattern": "constant", "rate": 1000, "duration_ms": 500}
