"""SSH service and QNX executor tests with fake asyncssh connections.
No network access and no QNX target are involved."""

import asyncio
import json
from types import SimpleNamespace

import asyncssh
import pytest

from app.models.experiment import ExperimentConfig
from app.services.executors import QnxEngineExecutor
from app.services.ssh_service import QnxSshService, SshError, map_exception
from tests.conftest import load_fixture


def engine_stdout(status=None) -> str:
    """Transport test double: the host-shim fixture (NOT QNX data) relabelled the way the real engine labels its
    output, so these tests exercise the SSH/launch/cancel path, not provenance. Provenance is tested separately."""
    doc = load_fixture("shim_constant.json")
    doc["data_source"] = "qnx_native_engine"
    doc.pop("provenance", None)
    if status:
        doc["status"] = status
    return json.dumps(doc)

RUN_ID = "0123456789abcdef0123456789abcdef"


@pytest.fixture
def qnx_settings(settings, tmp_path):
    key = tmp_path / "id_ed25519"
    key.write_text("dummy")
    kh = tmp_path / "known_hosts"
    kh.write_text("")
    engine = tmp_path / "engine.bin"
    engine.write_bytes(b"\x7fELF fake engine")
    settings.qnx_host = "127.0.0.1"
    settings.qnx_port = 2222
    settings.qnx_user = "qnxuser"
    settings.ssh_key_path = key
    settings.ssh_known_hosts = kh
    settings.local_engine_path = engine
    settings.cancel_grace_s = 0.5
    return settings


# ---------------------------------------------------------------- fakes ---

class FakeProcess:
    def __init__(self, stderr_lines, stdout_text, exit_status=0, hold=False):
        self._stderr_lines = list(stderr_lines)
        self._stdout_text = stdout_text
        self.exit_status = None
        self._final_exit = exit_status
        self._closed = asyncio.Event()
        self._hold = hold
        self.terminated = False
        if not hold:
            self._close()
        self.stdout = SimpleNamespace(read=self._read_stdout)
        self.stderr = self._stderr_iter()

    def _close(self):
        self.exit_status = self._final_exit
        self._closed.set()

    async def _stderr_iter(self):
        for line in self._stderr_lines:
            yield line + "\n"
            await asyncio.sleep(0)
        await self._closed.wait()

    async def _read_stdout(self):
        await self._closed.wait()
        return self._stdout_text

    async def wait_closed(self):
        await self._closed.wait()

    def finish(self, stdout_text, exit_status):
        self._stdout_text = stdout_text
        self._final_exit = exit_status
        self._close()

    def terminate(self):
        self.terminated = True

    def close(self):
        self._close()


class FakeConn:
    def __init__(self, process=None, remote_sum="", version_ok=True):
        self.commands = []
        self.process = process
        self.remote_sum = remote_sum
        self.version_ok = version_ok
        self.closed = False
        self.uploaded = None

    async def run(self, cmd, check=False, input=None, encoding="utf-8"):
        self.commands.append(cmd)
        ok = SimpleNamespace(exit_status=0, stdout="", stderr="")
        if cmd.startswith("uname"):
            return SimpleNamespace(exit_status=0, stdout="QNX localhost 8.0.0 2025/01/01-00:00:00EST x86pc x86_64\n",
                                   stderr="")
        if "--version" in cmd:
            if not self.version_ok:
                return SimpleNamespace(exit_status=1, stdout="", stderr="not found")
            return SimpleNamespace(exit_status=0, stdout='{"engine":"pulsebudget_engine","engine_version":"1.0.0"}\n',
                                   stderr="")
        if cmd.startswith("test -x") and "cat" in cmd:
            return SimpleNamespace(exit_status=0 if self.remote_sum else 1, stdout=self.remote_sum + "\n", stderr="")
        if cmd.startswith("kill -s TERM") and self.process is not None:
            self.process.finish(engine_stdout("cancelled"), 4)
        return ok

    async def create_process(self, cmd):
        self.commands.append(cmd)
        return self.process

    def start_sftp_client(self):
        conn = self

        class _Sftp:
            async def __aenter__(self):
                return self

            async def __aexit__(self, *a):
                return False

            async def put(self, local, remote):
                conn.uploaded = (local, remote)

        return _Sftp()

    def close(self):
        self.closed = True


def connector_returning(conn, captured=None):
    async def _connect(**kwargs):
        if captured is not None:
            captured.update(kwargs)
        return conn
    return _connect


def connector_raising(exc):
    async def _connect(**kwargs):
        raise exc
    return _connect


# ----------------------------------------------------------- ssh service ---

def test_map_exception_codes():
    assert map_exception(asyncssh.HostKeyNotVerifiable("bad key")).code == "host_key_not_verified"
    assert map_exception(asyncssh.PermissionDenied("denied")).code == "auth_failed"
    assert map_exception(ConnectionRefusedError("refused")).code == "connection_refused"
    assert map_exception(asyncio.TimeoutError()).code == "timeout"
    assert map_exception(OSError("no route")).code == "unreachable"
    assert map_exception(RuntimeError("x")).code == "ssh_error"
    assert map_exception(asyncssh.HostKeyNotVerifiable("x")).hint


def test_connect_kwargs_verify_host_keys(qnx_settings):
    captured = {}
    svc = QnxSshService(qnx_settings, connector=connector_returning(FakeConn(), captured))
    asyncio.run(svc.connect())
    assert captured["known_hosts"] == str(qnx_settings.ssh_known_hosts)
    assert captured["client_keys"] == [str(qnx_settings.ssh_key_path)]
    assert captured["username"] == "qnxuser" and captured["port"] == 2222


def test_connect_default_known_hosts_never_none(qnx_settings):
    qnx_settings.ssh_known_hosts = None
    captured = {}
    svc = QnxSshService(qnx_settings, connector=connector_returning(FakeConn(), captured))
    asyncio.run(svc.connect())
    assert "known_hosts" not in captured  # asyncssh default (~/.ssh/known_hosts) applies


def test_connect_mac_algs_passed_only_when_configured(qnx_settings):
    captured = {}
    asyncio.run(QnxSshService(qnx_settings, connector=connector_returning(FakeConn(), captured)).connect())
    assert "mac_algs" not in captured  # library defaults
    qnx_settings.ssh_mac_algs = "hmac-sha2-512"
    captured = {}
    asyncio.run(QnxSshService(qnx_settings, connector=connector_returning(FakeConn(), captured)).connect())
    assert captured["mac_algs"] == ["hmac-sha2-512"]
    assert captured["known_hosts"] == str(qnx_settings.ssh_known_hosts)  # verification unaffected


def test_mac_algs_setting_validation():
    from app.config import Settings
    s = Settings(_env_file=None, ssh_mac_algs=" hmac-sha2-512 , hmac-sha2-256-etm@openssh.com ")
    assert s.mac_alg_list == ["hmac-sha2-512", "hmac-sha2-256-etm@openssh.com"]
    assert Settings(_env_file=None, ssh_mac_algs="").mac_alg_list == []
    with pytest.raises(ValueError):
        Settings(_env_file=None, ssh_mac_algs="hmac;rm -rf /")


def test_connect_missing_key_and_known_hosts(qnx_settings, tmp_path):
    qnx_settings.ssh_key_path = tmp_path / "missing"
    with pytest.raises(SshError) as e:
        asyncio.run(QnxSshService(qnx_settings, connector=connector_returning(FakeConn())).connect())
    assert e.value.code == "key_not_found"


def test_connect_not_configured(settings):
    with pytest.raises(SshError) as e:
        asyncio.run(QnxSshService(settings).connect())
    assert e.value.code == "not_configured"


@pytest.mark.parametrize("exc,code,reachable", [
    (ConnectionRefusedError("refused"), "connection_refused", False),
    (asyncssh.HostKeyNotVerifiable("mismatch"), "host_key_not_verified", True),
    (asyncssh.PermissionDenied("denied"), "auth_failed", True),
    (asyncio.TimeoutError(), "timeout", False),
])
def test_status_reports_failures(qnx_settings, exc, code, reachable):
    st = asyncio.run(QnxSshService(qnx_settings, connector=connector_raising(exc)).status())
    assert st.configured and not st.authenticated and st.reachable is reachable
    assert st.diagnostics[0].code == code and st.diagnostics[0].hint


def test_status_success(qnx_settings):
    conn = FakeConn()
    st = asyncio.run(QnxSshService(qnx_settings, connector=connector_returning(conn)).status())
    assert st.reachable and st.authenticated and st.host_key_verified
    assert st.uname.startswith("QNX") and st.engine_deployed and st.engine_version == "1.0.0"
    assert conn.closed


def test_status_engine_missing(qnx_settings):
    st = asyncio.run(QnxSshService(qnx_settings, connector=connector_returning(FakeConn(version_ok=False))).status())
    assert not st.engine_deployed
    assert any(d.code == "engine_not_deployed" for d in st.diagnostics)


def test_deploy_uploads_then_skips_when_up_to_date(qnx_settings):
    from app.services.ssh_service import sha256_file
    svc = QnxSshService(qnx_settings)
    conn = FakeConn()
    res = asyncio.run(svc.deploy(conn))
    assert res.uploaded and conn.uploaded[1].endswith("pulsebudget_engine.upload")
    assert any(c.startswith("chmod 755") and "mv -f" in c for c in conn.commands)
    conn2 = FakeConn(remote_sum=sha256_file(qnx_settings.local_engine_path))
    res2 = asyncio.run(svc.deploy(conn2))
    assert not res2.uploaded and conn2.uploaded is None


def test_deploy_requires_built_engine(qnx_settings, tmp_path):
    qnx_settings.local_engine_path = tmp_path / "nope"
    with pytest.raises(SshError) as e:
        asyncio.run(QnxSshService(qnx_settings).deploy(FakeConn()))
    assert e.value.code == "engine_not_built"


def test_kill_validates_pid(qnx_settings):
    svc = QnxSshService(qnx_settings)
    with pytest.raises(ValueError):
        asyncio.run(svc.kill(FakeConn(), 1))
    with pytest.raises(ValueError):
        asyncio.run(svc.kill(FakeConn(), 123, "HUP; reboot"))


# -------------------------------------------------------------- executor ---

def run_executor(settings, conn, cfg=None, cancel_after=None):
    svc = QnxSshService(settings, connector=connector_returning(conn))
    ex = QnxEngineExecutor(settings, svc)
    events = []

    async def go():
        cancel = asyncio.Event()
        if cancel_after is not None:
            asyncio.get_running_loop().call_later(cancel_after, cancel.set)
        return await ex.run(RUN_ID, cfg or ExperimentConfig(rate=1000, duration_ms=500),
                            lambda t, d: events.append((t, d)), cancel)

    return asyncio.run(go()), events


def test_executor_success(qnx_settings):
    stdout = engine_stdout()
    proc = FakeProcess([
        json.dumps({"type": "started", "run_id": RUN_ID, "pid": 4242, "engine_version": "1.0.0"}),
        json.dumps({"type": "progress", "run_id": RUN_ID, "elapsed_ms": 100, "attempted": 10, "sent_ok": 10,
                    "send_failed": 0, "received": 9, "outstanding": 1, "phase": "sending"}),
        "some non-json diagnostic",
        json.dumps({"type": "finished", "run_id": RUN_ID, "status": "completed"}),
    ], stdout)
    conn = FakeConn(process=proc)
    out, events = run_executor(qnx_settings, conn)
    assert out.error is None and not out.cancelled and out.exit_code == 0
    assert out.result["counts"]["attempted"] == 1000
    assert out.remote["pid"] == 4242
    types = [t for t, _ in events]
    assert "engine_started" in types and "progress" in types and "engine_finished" in types
    assert out.stderr_tail == ["some non-json diagnostic"]
    launch = next(c for c in conn.commands if "--run-id" in c)
    assert launch.startswith(qnx_settings.remote_engine_path) and RUN_ID in launch
    assert any(c.startswith("rm -f ") and c.endswith(f"{RUN_ID}.pid") for c in conn.commands)
    assert conn.closed


def test_executor_cancellation_sends_sigterm(qnx_settings):
    proc = FakeProcess([json.dumps({"type": "started", "run_id": RUN_ID, "pid": 4242})], "", hold=True)
    conn = FakeConn(process=proc)
    out, events = run_executor(qnx_settings, conn, cancel_after=0.2)
    assert "kill -s TERM 4242" in conn.commands
    assert out.cancelled and out.result["status"] == "cancelled"


def test_executor_timeout_escalates_to_sigkill(qnx_settings):
    qnx_settings.execution_margin_s = 5
    proc = FakeProcess([json.dumps({"type": "started", "run_id": RUN_ID, "pid": 777})], "", hold=True)

    class StubbornConn(FakeConn):
        async def run(self, cmd, **kw):
            if cmd.startswith("kill -s TERM"):
                self.commands.append(cmd)
                return SimpleNamespace(exit_status=0, stdout="", stderr="")  # ignored by the "engine"
            return await super().run(cmd, **kw)

    conn = StubbornConn(process=proc)
    cfg = ExperimentConfig(rate=1000, duration_ms=100, drain_timeout_ms=0)
    import app.services.executors as ex_mod
    orig = ex_mod.execution_timeout_s
    ex_mod.execution_timeout_s = lambda c, s: 0.2
    try:
        out, _ = run_executor(qnx_settings, conn, cfg=cfg)
    finally:
        ex_mod.execution_timeout_s = orig
    assert "kill -s TERM 777" in conn.commands and "kill -s KILL 777" in conn.commands
    assert out.timed_out and out.error.code == "execution_timeout"


def _patched_timeout(seconds):
    import app.services.executors as ex_mod
    orig = ex_mod.execution_timeout_s
    ex_mod.execution_timeout_s = lambda c, s: seconds
    return lambda: setattr(ex_mod, "execution_timeout_s", orig)


def test_executor_timeout_with_partial_result_is_failure_not_cancel(qnx_settings):
    # The engine honours SIGTERM and returns a partial "cancelled" document, but the
    # user never cancelled: this must be reported as an execution timeout.
    proc = FakeProcess([json.dumps({"type": "started", "run_id": RUN_ID, "pid": 4242})], "", hold=True)
    restore = _patched_timeout(0.2)
    try:
        out, _ = run_executor(qnx_settings, FakeConn(process=proc))
    finally:
        restore()
    assert out.timed_out and not out.cancelled
    assert out.error.code == "execution_timeout" and "partial result kept" in out.error.message
    assert out.result is not None and out.result["status"] == "cancelled"


def test_executor_cancel_before_started_line_uses_pid_file(qnx_settings):
    proc = FakeProcess([], "", hold=True)  # no "started" line yet

    class PidFileConn(FakeConn):
        async def run(self, cmd, **kw):
            if cmd.startswith("cat ") and cmd.endswith(".pid 2>/dev/null"):
                self.commands.append(cmd)
                return SimpleNamespace(exit_status=0, stdout="4321\n", stderr="")
            return await super().run(cmd, **kw)

    conn = PidFileConn(process=proc)
    out, _ = run_executor(qnx_settings, conn, cancel_after=0.1)
    assert "kill -s TERM 4321" in conn.commands
    assert out.cancelled and out.error is None


def test_executor_stream_error_still_parses_result(qnx_settings):
    stdout = engine_stdout()
    proc = FakeProcess([], stdout)

    async def broken_stderr():
        raise UnicodeDecodeError("utf-8", b"\xff", 0, 1, "bad byte")
        yield  # pragma: no cover

    proc.stderr = broken_stderr()
    conn = FakeConn(process=proc)
    out, _ = run_executor(qnx_settings, conn)
    assert out.error is None and out.result["counts"]["attempted"] == 1000
    assert any("stderr" in w for w in out.warnings)
    assert any(c.startswith("rm -f ") for c in conn.commands)


def test_executor_connection_failure(qnx_settings):
    svc = QnxSshService(qnx_settings, connector=connector_raising(ConnectionRefusedError("refused")))
    ex = QnxEngineExecutor(qnx_settings, svc)
    out = asyncio.run(ex.run(RUN_ID, ExperimentConfig(), lambda t, d: None, asyncio.Event()))
    assert out.error.code == "connection_refused" and out.result is None


def test_executor_invalid_output(qnx_settings):
    proc = FakeProcess([], "garbage", exit_status=3)
    out, _ = run_executor(qnx_settings, FakeConn(process=proc))
    assert out.error.code == "invalid_engine_output" and out.exit_code == 3


def test_executor_engine_not_deployed_without_autodeploy(qnx_settings):
    qnx_settings.auto_deploy = False
    out, _ = run_executor(qnx_settings, FakeConn(version_ok=False))
    assert out.error.code == "engine_not_deployed"


def test_executor_refuses_a_document_not_labelled_as_qnx(qnx_settings):
    """If a host-shim fixture ever came back from the guest, it must not be stored as a measurement."""
    host_fixture = json.dumps(load_fixture("shim_constant.json"))
    proc = FakeProcess([json.dumps({"type": "started", "run_id": RUN_ID, "pid": 4242})], host_fixture)
    out, _ = run_executor(qnx_settings, FakeConn(process=proc))
    assert out.result is None and out.error.code == "unexpected_data_source"
