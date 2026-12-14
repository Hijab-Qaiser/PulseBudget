"""Experiment executors.

``QnxEngineExecutor`` runs the real native engine on the QNX guest over SSH.
``SyntheticExecutor`` produces clearly labelled simulated results for
offline UI previews only; it is disabled unless explicitly enabled.
"""

from __future__ import annotations

import asyncio
import json
from dataclasses import dataclass, field
from typing import Any, Callable, Optional, Protocol

from pydantic import ValidationError

from ..config import Settings
from ..models.common import ErrorBody
from ..models.engine_result import EngineResult
from ..models.experiment import ExperimentConfig
from .ssh_service import QnxSshService, SshError
from .synthetic import generate_synthetic_result
from .validation import build_engine_argv, execution_timeout_s, remote_pid_path, to_command

Emit = Callable[[str, dict], None]


@dataclass
class ExecutionOutcome:
    result: Optional[dict[str, Any]] = None
    exit_code: Optional[int] = None
    cancelled: bool = False
    timed_out: bool = False
    error: Optional[ErrorBody] = None
    stderr_tail: list[str] = field(default_factory=list)
    remote: dict[str, Any] = field(default_factory=dict)
    warnings: list[str] = field(default_factory=list)


class Executor(Protocol):
    async def run(self, run_id: str, cfg: ExperimentConfig, emit: Emit, cancel: asyncio.Event) -> ExecutionOutcome:
        ...


QNX_DATA_SOURCE = "qnx_native_engine"


def parse_engine_output(stdout: str, require_qnx: bool = False) -> tuple[Optional[dict[str, Any]], Optional[ErrorBody]]:
    """Parse and schema-check an engine result document. With ``require_qnx`` the document must also be labelled
    as a QNX engine run, so host-shim test fixtures (``host_shim_test_fixture``) can never be ingested as a
    measurement."""
    text = (stdout or "").strip()
    if not text:
        return None, ErrorBody(code="no_engine_output", message="the engine produced no result document")
    try:
        doc = json.loads(text)
    except ValueError as exc:
        return None, ErrorBody(code="invalid_engine_output", message=f"engine output is not valid JSON: {exc}")
    try:
        EngineResult.model_validate(doc)
    except ValidationError as exc:
        return None, ErrorBody(
            code="invalid_engine_output",
            message="engine output does not match the expected schema",
            details=json.loads(exc.json())[:10],
        )
    if require_qnx and doc.get("data_source") != QNX_DATA_SOURCE:
        return None, ErrorBody(code="unexpected_data_source",
                               message=f"engine output is labelled {doc.get('data_source')!r}, not "
                                       f"{QNX_DATA_SOURCE!r}; refusing to store it as a QNX measurement")
    return doc, None


class QnxEngineExecutor:
    def __init__(self, settings: Settings, ssh: QnxSshService):
        self.settings = settings
        self.ssh = ssh

    async def run(self, run_id: str, cfg: ExperimentConfig, emit: Emit, cancel: asyncio.Event) -> ExecutionOutcome:
        s = self.settings
        out = ExecutionOutcome(remote={"host": s.qnx_host, "port": s.qnx_port, "run_id": run_id})
        emit("log", {"message": f"connecting to QNX guest {s.qnx_host}:{s.qnx_port}"})
        try:
            conn = await self.ssh.connect()
        except SshError as err:
            out.error = ErrorBody(code=err.code, message=err.message, details={"hint": err.hint})
            return out

        try:
            # 1. Deployment / version check.
            try:
                if s.auto_deploy:
                    dep = await self.ssh.deploy(conn)
                    emit("log", {"message": "engine uploaded" if dep.uploaded else "engine up to date",
                                 "engine_version": dep.engine_version, "sha256": dep.sha256})
                    out.remote["engine_sha256"] = dep.sha256
                else:
                    version = await self.ssh.engine_version(conn)
                    if version is None:
                        out.error = ErrorBody(code="engine_not_deployed",
                                              message="native engine not found on the guest and auto-deploy is off",
                                              details={"hint": "POST /api/qnx/deploy"})
                        return out
            except SshError as err:
                out.error = ErrorBody(code=err.code, message=err.message, details={"hint": err.hint})
                return out

            if cancel.is_set():
                out.cancelled = True
                return out

            # 2. Launch.
            argv = build_engine_argv(cfg, run_id, s)
            command = to_command(argv)
            out.remote["command"] = command
            emit("log", {"message": "starting native engine", "command": command})
            try:
                proc = await conn.create_process(command)
            except BaseException as exc:  # noqa: BLE001
                if isinstance(exc, asyncio.CancelledError):
                    raise
                out.error = ErrorBody(code="launch_failed", message=f"could not start engine: {exc}")
                return out

            pid_holder: dict[str, int] = {}

            async def read_stderr() -> None:
                async for line in proc.stderr:
                    line = line.rstrip("\r\n")
                    if not line:
                        continue
                    try:
                        ev = json.loads(line)
                    except ValueError:
                        out.stderr_tail = (out.stderr_tail + [line])[-50:]
                        continue
                    if not isinstance(ev, dict):
                        continue
                    etype = ev.get("type")
                    if etype == "started" and isinstance(ev.get("pid"), int):
                        pid_holder["pid"] = ev["pid"]
                        out.remote["pid"] = ev["pid"]
                        emit("engine_started", {"pid": ev["pid"], "engine_version": ev.get("engine_version")})
                    elif etype == "progress":
                        emit("progress", {k: v for k, v in ev.items() if k not in ("type", "run_id")})
                    elif etype == "finished":
                        emit("engine_finished", {"status": ev.get("status")})
                    elif etype == "error":
                        emit("engine_error", {k: v for k, v in ev.items() if k != "type"})
                        out.stderr_tail = (out.stderr_tail + [line])[-50:]
                    else:
                        out.stderr_tail = (out.stderr_tail + [line])[-50:]

            stdout_task = asyncio.create_task(proc.stdout.read())
            stderr_task = asyncio.create_task(read_stderr())
            closed_task = asyncio.create_task(proc.wait_closed())
            cancel_task = asyncio.create_task(cancel.wait())

            timeout = execution_timeout_s(cfg, s)
            tasks = (stdout_task, stderr_task, closed_task, cancel_task)
            try:
                done, _ = await asyncio.wait({closed_task, cancel_task}, timeout=timeout,
                                             return_when=asyncio.FIRST_COMPLETED)
                if closed_task not in done:
                    out.timed_out = not done
                    out.cancelled = cancel_task in done
                    reason = "cancellation requested" if out.cancelled else f"execution timeout ({timeout:.0f}s)"
                    emit("log", {"message": f"{reason}: stopping remote engine"})
                    await self._stop_remote(conn, proc, pid_holder.get("pid"), run_id, closed_task, emit)
            except asyncio.CancelledError:
                # The executor itself is being torn down (backend shutdown): never leave
                # the engine stressing the target. Best-effort stop, then propagate.
                for t in tasks:
                    t.cancel()
                try:
                    await asyncio.wait_for(
                        self._stop_remote(conn, proc, pid_holder.get("pid"), run_id, closed_task, emit), timeout=10)
                except BaseException:  # noqa: BLE001
                    pass
                raise
            cancel_task.cancel()

            stdout = ""
            try:
                stdout = await asyncio.wait_for(stdout_task, timeout=10)
            except (asyncio.TimeoutError, TimeoutError):
                out.warnings.append("timed out collecting engine stdout")
            except Exception as exc:  # noqa: BLE001 - keep going: parse what we can, clean up
                out.warnings.append(f"error reading engine stdout: {type(exc).__name__}: {exc}")
            try:
                await asyncio.wait_for(stderr_task, timeout=5)
            except (asyncio.TimeoutError, TimeoutError):
                stderr_task.cancel()
            except Exception as exc:  # noqa: BLE001
                out.warnings.append(f"error reading engine stderr: {type(exc).__name__}: {exc}")
            out.exit_code = proc.exit_status

            result, perr = parse_engine_output(stdout, require_qnx=True)
            out.result = result
            if out.timed_out:
                # A timeout is a failure even if SIGTERM produced a partial ("cancelled") result.
                out.cancelled = False
                out.error = ErrorBody(code="execution_timeout",
                                      message=f"engine exceeded the execution timeout of {timeout:.0f}s"
                                              + ("; partial result kept" if result is not None else ""))
            elif result is None and not out.cancelled:
                out.error = perr
            elif result is not None and result.get("status") == "cancelled":
                out.cancelled = True

            # 3. Cleanup (pid file is normally removed by the engine itself). Only remove it
            #    once the remote process is known to be gone, so a stray engine stays findable.
            if closed_task.done():
                try:
                    await self.ssh.run(conn, f"rm -f {remote_pid_path(run_id, s)}", timeout=10)
                except SshError as err:
                    out.warnings.append(f"remote cleanup failed: {err.message}")
            else:
                out.warnings.append(f"could not confirm that the remote engine exited; pid file kept at "
                                    f"{remote_pid_path(run_id, s)}")
            return out
        finally:
            conn.close()

    async def _remote_pid(self, conn: Any, run_id: str) -> Optional[int]:
        """Reads the engine's pid file (used when the 'started' line was not seen yet)."""
        try:
            res = await self.ssh.run(conn, f"cat {remote_pid_path(run_id, self.settings)} 2>/dev/null", timeout=10)
        except SshError:
            return None
        text = (res.stdout or "").strip()
        return int(text) if res.exit_status == 0 and text.isdigit() and int(text) > 1 else None

    async def _stop_remote(self, conn: Any, proc: Any, pid: Optional[int], run_id: str,
                           closed_task: asyncio.Task, emit: Emit) -> None:
        s = self.settings
        if not pid:
            # Cancelled before the "started" line arrived: give the engine a moment to
            # write its pid file rather than relying on SSH signal requests alone.
            for _ in range(10):
                pid = await self._remote_pid(conn, run_id)
                if pid or closed_task.done():
                    break
                await asyncio.sleep(0.2)
        if pid:
            try:
                await self.ssh.kill(conn, pid, "TERM")
            except SshError as err:
                emit("log", {"message": f"SIGTERM failed: {err.message}"})
        else:
            try:
                proc.terminate()
            except Exception:  # noqa: BLE001 - signal requests may be unsupported
                pass
        try:
            await asyncio.wait_for(asyncio.shield(closed_task), timeout=s.cancel_grace_s)
            return
        except (asyncio.TimeoutError, TimeoutError):
            pass
        emit("log", {"message": "engine did not exit after SIGTERM; sending SIGKILL"})
        if not pid:
            pid = await self._remote_pid(conn, run_id)
        if pid:
            try:
                await self.ssh.kill(conn, pid, "KILL")
            except SshError:
                pass
        else:
            emit("log", {"message": "engine pid unknown; closing the SSH channel"})
        proc.close()
        try:
            await asyncio.wait_for(asyncio.shield(closed_task), timeout=5)
        except (asyncio.TimeoutError, TimeoutError):
            pass


class SyntheticExecutor:
    """Simulated runs for offline previews. Results carry
    ``data_source = "synthetic"`` and must never be presented as QNX data."""

    def __init__(self, settings: Settings):
        self.settings = settings

    async def run(self, run_id: str, cfg: ExperimentConfig, emit: Emit, cancel: asyncio.Event) -> ExecutionOutcome:
        out = ExecutionOutcome(remote={"synthetic": True})
        emit("log", {"message": "SYNTHETIC PREVIEW: no QNX target involved; results are simulated"})
        total_s = (cfg.duration_ms / 1000.0) * self.settings.synthetic_time_scale
        steps = max(1, min(40, int(total_s / 0.1)))
        cancelled_at: Optional[float] = None
        for k in range(1, steps + 1):
            try:
                await asyncio.wait_for(cancel.wait(), timeout=total_s / steps)
                cancelled_at = (k - 1) / steps
                break
            except (asyncio.TimeoutError, TimeoutError):
                pass
            frac = k / steps
            n = int(cfg.expected_pulses * frac)
            emit("progress", {"elapsed_ms": int(cfg.duration_ms * frac), "attempted": n, "sent_ok": n,
                              "send_failed": 0, "received": n, "outstanding": 0, "phase": "sending",
                              "synthetic": True})
        result = generate_synthetic_result(run_id, cfg, cancelled_fraction=cancelled_at)
        out.result = result
        out.cancelled = cancelled_at is not None
        out.exit_code = 4 if out.cancelled else 0
        return out
