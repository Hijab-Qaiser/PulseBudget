"""SSH connectivity to the QNX guest (asyncssh).

Security properties:
  * Key-based authentication (explicit key file and/or ssh-agent).
  * Host keys are ALWAYS verified against known_hosts; verification is never
    disabled (``known_hosts=None`` is never passed to asyncssh).
  * Remote commands are built only from validated values and shell-quoted.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import shlex
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Awaitable, Callable, Optional

import asyncssh

from ..config import Settings
from ..models.analysis import DeployResult, Diagnostic, QnxInfo, QnxStatus
from ..utils.timeutil import utcnow


class SshError(Exception):
    def __init__(self, code: str, message: str, hint: Optional[str] = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.hint = hint

    def diagnostic(self) -> Diagnostic:
        return Diagnostic(level="error", code=self.code, message=self.message, hint=self.hint)


@dataclass
class CommandResult:
    exit_status: Optional[int]
    stdout: str
    stderr: str


Connector = Callable[..., Awaitable[Any]]

_HINT_UNREACHABLE = (
    "Check that the QNX VM is running, that sshd is enabled in the image, and that the host port is "
    "forwarded to guest port 22 (e.g. QEMU -nic user,hostfwd=tcp:127.0.0.1:2222-:22). Then set PB_QNX_HOST/PB_QNX_PORT."
)
_HINT_HOSTKEY = (
    "The guest's host key is not in known_hosts. Verify the fingerprint on the guest console "
    "(ssh-keygen -lf /var/ssh/ssh_host_ed25519_key) and add it, e.g. with scripts\\trust-host-key.ps1. "
    "Host-key verification is never disabled."
)
_HINT_AUTH = (
    "Key authentication failed. Install your public key in the guest user's ~/.ssh/authorized_keys and set "
    "PB_SSH_KEY_PATH (or load the key into ssh-agent)."
)


def map_exception(exc: BaseException) -> SshError:
    if isinstance(exc, SshError):
        return exc
    if isinstance(exc, asyncssh.HostKeyNotVerifiable):
        return SshError("host_key_not_verified", f"host key verification failed: {exc}", _HINT_HOSTKEY)
    if isinstance(exc, asyncssh.PermissionDenied):
        return SshError("auth_failed", f"SSH authentication failed: {exc}", _HINT_AUTH)
    if isinstance(exc, asyncssh.KeyImportError):
        return SshError("bad_key", f"could not load SSH private key: {exc}", "Check PB_SSH_KEY_PATH / passphrase.")
    if isinstance(exc, (asyncio.TimeoutError, TimeoutError)):
        return SshError("timeout", "SSH operation timed out", _HINT_UNREACHABLE)
    if isinstance(exc, ConnectionRefusedError):
        return SshError("connection_refused", f"connection refused: {exc}", _HINT_UNREACHABLE)
    if isinstance(exc, FileNotFoundError):
        return SshError("file_not_found", str(exc), "Check PB_SSH_KEY_PATH and PB_SSH_KNOWN_HOSTS.")
    if isinstance(exc, asyncssh.DisconnectError):
        return SshError("disconnected", f"SSH disconnected: {exc}", _HINT_UNREACHABLE)
    if isinstance(exc, asyncssh.ChannelOpenError):
        return SshError("channel_error", f"SSH channel error: {exc}", None)
    if isinstance(exc, OSError):
        return SshError("unreachable", f"network error: {exc}", _HINT_UNREACHABLE)
    return SshError("ssh_error", f"{type(exc).__name__}: {exc}", None)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


class QnxSshService:
    def __init__(self, settings: Settings, connector: Optional[Connector] = None):
        self.settings = settings
        self._connector: Connector = connector or asyncssh.connect

    # -- connection --------------------------------------------------------
    def _connect_kwargs(self) -> dict[str, Any]:
        s = self.settings
        kwargs: dict[str, Any] = {
            "host": s.qnx_host,
            "port": s.qnx_port,
            "username": s.qnx_user,
            "connect_timeout": s.ssh_connect_timeout_s,
        }
        if s.ssh_key_path is not None:
            if not Path(s.ssh_key_path).is_file():
                raise SshError(
                    "key_not_found", f"SSH key file not found: {s.ssh_key_path}", "Check PB_SSH_KEY_PATH."
                )
            kwargs["client_keys"] = [str(s.ssh_key_path)]
            if s.ssh_key_passphrase:
                kwargs["passphrase"] = s.ssh_key_passphrase
        if s.ssh_known_hosts is not None:
            if not Path(s.ssh_known_hosts).is_file():
                raise SshError(
                    "known_hosts_not_found",
                    f"known_hosts file not found: {s.ssh_known_hosts}",
                    _HINT_HOSTKEY,
                )
            kwargs["known_hosts"] = str(s.ssh_known_hosts)
        # NOTE: when ssh_known_hosts is unset we rely on asyncssh's default
        # (~/.ssh/known_hosts). We never pass known_hosts=None.
        if s.mac_alg_list:
            kwargs["mac_algs"] = s.mac_alg_list
        return kwargs

    async def connect(self) -> Any:
        if not self.settings.qnx_configured:
            raise SshError(
                "not_configured",
                "QNX connection is not configured",
                "Set PB_QNX_HOST, PB_QNX_PORT, PB_QNX_USER and PB_SSH_KEY_PATH in backend/.env.",
            )
        try:
            kwargs = self._connect_kwargs()
            return await asyncio.wait_for(self._connector(**kwargs), timeout=self.settings.ssh_connect_timeout_s + 2)
        except BaseException as exc:  # noqa: BLE001 - mapped to diagnostics
            if isinstance(exc, asyncio.CancelledError):
                raise
            raise map_exception(exc) from exc

    async def run(self, conn: Any, command: str, timeout: Optional[float] = None) -> CommandResult:
        try:
            res = await asyncio.wait_for(
                conn.run(command, check=False), timeout=timeout or self.settings.ssh_command_timeout_s
            )
        except BaseException as exc:  # noqa: BLE001
            if isinstance(exc, asyncio.CancelledError):
                raise
            raise map_exception(exc) from exc
        return CommandResult(
            exit_status=res.exit_status,
            stdout=res.stdout if isinstance(res.stdout, str) else (res.stdout or b"").decode("utf-8", "replace"),
            stderr=res.stderr if isinstance(res.stderr, str) else (res.stderr or b"").decode("utf-8", "replace"),
        )

    # -- engine helpers ----------------------------------------------------
    async def engine_version(self, conn: Any) -> Optional[str]:
        path = shlex.quote(self.settings.remote_engine_path)
        res = await self.run(conn, f"test -x {path} && {path} --version")
        if res.exit_status != 0:
            return None
        try:
            return str(json.loads(res.stdout.strip().splitlines()[-1])["engine_version"])
        except (ValueError, KeyError, IndexError):
            return None

    async def deploy(self, conn: Any, force: bool = False) -> DeployResult:
        s = self.settings
        local = Path(s.local_engine_path)
        if not local.is_file():
            raise SshError(
                "engine_not_built",
                f"native engine binary not found at {local}",
                "Build it first: powershell -File scripts\\build-native.ps1",
            )
        digest = sha256_file(local)
        q_dir = shlex.quote(s.remote_dir)
        q_bin = shlex.quote(s.remote_engine_path)
        q_sum = shlex.quote(s.remote_engine_path + ".sha256")
        q_tmp = shlex.quote(s.remote_engine_path + ".upload")
        diags: list[Diagnostic] = []

        res = await self.run(conn, f"mkdir -p {q_dir} && chmod 700 {q_dir}")
        if res.exit_status != 0:
            raise SshError("remote_dir_failed", f"cannot create {s.remote_dir}: {res.stderr.strip()}",
                           "Choose a writable PB_REMOTE_DIR on the guest.")

        if not force:
            res = await self.run(conn, f"test -x {q_bin} && cat {q_sum} 2>/dev/null")
            if res.exit_status == 0 and res.stdout.strip() == digest:
                version = await self.engine_version(conn)
                diags.append(Diagnostic(level="info", code="up_to_date", message="remote engine already up to date"))
                return DeployResult(uploaded=False, remote_path=s.remote_engine_path, local_path=str(local),
                                    sha256=digest, engine_version=version, diagnostics=diags)

        data = local.read_bytes()
        uploaded = False
        try:
            async with conn.start_sftp_client() as sftp:
                await sftp.put(str(local), s.remote_engine_path + ".upload")
            uploaded = True
        except BaseException as exc:  # noqa: BLE001 - fall back to streaming over stdin
            if isinstance(exc, asyncio.CancelledError):
                raise
            diags.append(Diagnostic(level="warning", code="sftp_unavailable",
                                    message=f"SFTP upload failed ({type(exc).__name__}); falling back to cat over SSH"))
        if not uploaded:
            try:
                r = await asyncio.wait_for(
                    conn.run(f"cat > {q_tmp}", input=data, encoding=None, check=False),
                    timeout=max(60.0, s.ssh_command_timeout_s),
                )
            except BaseException as exc:  # noqa: BLE001
                if isinstance(exc, asyncio.CancelledError):
                    raise
                raise map_exception(exc) from exc
            if r.exit_status != 0:
                raise SshError("upload_failed", "binary upload failed", "Check free space in PB_REMOTE_DIR.")

        res = await self.run(conn, f"chmod 755 {q_tmp} && mv -f {q_tmp} {q_bin} && echo {digest} > {q_sum}")
        if res.exit_status != 0:
            raise SshError("install_failed", f"could not install engine: {res.stderr.strip()}")
        version = await self.engine_version(conn)
        if version is None:
            raise SshError(
                "engine_not_runnable",
                "engine uploaded but '--version' failed on the guest",
                "Check that the binary was built for x86_64 QNX and that the guest has the required libraries "
                "(libc.so.6, libm.so.3, libgcc_s.so.1).",
            )
        diags.append(Diagnostic(level="info", code="uploaded", message=f"uploaded {len(data)} bytes"))
        return DeployResult(uploaded=True, remote_path=s.remote_engine_path, local_path=str(local),
                            sha256=digest, engine_version=version, diagnostics=diags)

    async def kill(self, conn: Any, pid: int, signal_name: str = "TERM") -> CommandResult:
        if not isinstance(pid, int) or pid <= 1 or signal_name not in ("TERM", "KILL", "INT"):
            raise ValueError("invalid pid or signal")
        return await self.run(conn, f"kill -s {signal_name} {pid}", timeout=10)

    # -- status / info -----------------------------------------------------
    async def status(self) -> QnxStatus:
        s = self.settings
        diags: list[Diagnostic] = []
        st = QnxStatus(
            configured=s.qnx_configured, host=s.qnx_host, port=s.qnx_port, username=s.qnx_user,
            reachable=False, authenticated=False, host_key_verified=False, engine_deployed=False,
            checked_at=utcnow(), diagnostics=[],
        )
        diags = st.diagnostics  # pydantic copies lists on construction; append to the model's own list
        if not s.qnx_configured:
            diags.append(Diagnostic(level="error", code="not_configured", message="QNX connection is not configured",
                                    hint="Set PB_QNX_HOST, PB_QNX_PORT, PB_QNX_USER and PB_SSH_KEY_PATH."))
            return st
        t0 = time.perf_counter()
        try:
            conn = await self.connect()
        except SshError as err:
            if err.code in ("auth_failed", "host_key_not_verified", "bad_key"):
                st.reachable = True  # TCP + SSH handshake reached the server
            diags.append(err.diagnostic())
            return st
        st.reachable = st.authenticated = st.host_key_verified = True
        try:
            res = await self.run(conn, "uname -a")
            st.round_trip_ms = round((time.perf_counter() - t0) * 1000.0, 1)
            st.uname = res.stdout.strip() or None
            if st.uname and not st.uname.startswith("QNX"):
                diags.append(Diagnostic(level="warning", code="not_qnx",
                                        message=f"remote system does not report QNX: {st.uname}"))
            version = await self.engine_version(conn)
            st.engine_deployed = version is not None
            st.engine_version = version
            if version is None:
                diags.append(Diagnostic(level="warning", code="engine_not_deployed",
                                        message="native engine not found on the guest",
                                        hint="POST /api/qnx/deploy or run scripts\\deploy-native.ps1"))
        except SshError as err:
            diags.append(err.diagnostic())
        finally:
            conn.close()
        return st

    async def info(self) -> QnxInfo:
        conn = await self.connect()
        diags: list[Diagnostic] = []
        uname: dict[str, str] = {}
        engine_env = None
        pidin = None
        try:
            for key, flag in (("sysname", "-s"), ("nodename", "-n"), ("release", "-r"), ("version", "-v"),
                              ("machine", "-m")):
                r = await self.run(conn, f"uname {flag}")
                if r.exit_status == 0:
                    uname[key] = r.stdout.strip()
            path = shlex.quote(self.settings.remote_engine_path)
            r = await self.run(conn, f"test -x {path} && {path} --print-env")
            if r.exit_status == 0:
                try:
                    engine_env = json.loads(r.stdout.strip())
                except ValueError:
                    diags.append(Diagnostic(level="warning", code="bad_engine_env", message="could not parse engine environment"))
            else:
                diags.append(Diagnostic(level="info", code="engine_not_deployed",
                                        message="engine not deployed; CPU count and clock period unavailable"))
            r = await self.run(conn, "pidin info")
            if r.exit_status == 0:
                pidin = r.stdout[:4096]
        finally:
            conn.close()
        return QnxInfo(host=self.settings.qnx_host or "", uname=uname, engine_environment=engine_env,
                       pidin_info=pidin, collected_at=utcnow(), diagnostics=diags)
