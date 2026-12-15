"""Application settings, loaded from environment variables (prefix ``PB_``)
and an optional ``backend/.env`` file. Never commit real credentials."""

from __future__ import annotations

import re
from functools import lru_cache
from pathlib import Path
from typing import Optional

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = BACKEND_DIR.parent

_REMOTE_PATH_RE = re.compile(r"^/[A-Za-z0-9_./-]{1,200}$")
_HOST_RE = re.compile(r"^[A-Za-z0-9.:\-\[\]]{1,253}$")
_USER_RE = re.compile(r"^[A-Za-z0-9_.\-]{1,32}$")
_ALG_RE = re.compile(r"^[a-z0-9@._\-]{1,64}$")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="PB_",
        env_file=str(BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "PulseBudget"
    api_version: str = "1.0.0"

    # --- HTTP server ---------------------------------------------------
    host: str = "127.0.0.1"  # localhost only by default
    port: int = Field(8000, ge=1, le=65535)
    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]

    # --- Single-process hosting (optional) --------------------------------
    # Directory with the built frontend (frontend/dist). When set, the backend
    # serves it at "/" next to the API, so one process and one port is enough.
    frontend_dist: Optional[Path] = None
    # When set, every request needs HTTP Basic credentials with this password
    # (any user name). The API has no other authentication.
    access_password: Optional[str] = None
    # One line shown at the top of the dashboard about where this instance runs
    # (for example that the guest CPU is emulated). Plain text.
    environment_note: Optional[str] = Field(None, max_length=300)
    # A file whose first line is shown as a startup status (for example while a
    # baseline set is being measured). Absent or empty file -> nothing shown.
    startup_status_file: Optional[Path] = None

    # --- Storage -------------------------------------------------------
    data_dir: Path = REPO_ROOT / "data"

    # --- QNX guest over SSH --------------------------------------------
    qnx_host: Optional[str] = None
    qnx_port: int = Field(22, ge=1, le=65535)
    qnx_user: Optional[str] = None
    ssh_key_path: Optional[Path] = None
    ssh_key_passphrase: Optional[str] = None  # prefer an ssh-agent instead
    # None -> asyncssh default (~/.ssh/known_hosts). Verification is never disabled.
    ssh_known_hosts: Optional[Path] = None
    # Comma-separated MAC algorithm preference (e.g. "hmac-sha2-512"). Empty ->
    # library defaults. Needed when a forwarded link corrupts some MAC modes.
    ssh_mac_algs: Optional[str] = None
    ssh_connect_timeout_s: float = Field(10.0, gt=0, le=120)
    ssh_command_timeout_s: float = Field(30.0, gt=0, le=600)
    remote_dir: str = "/tmp/pulsebudget"
    local_engine_path: Path = REPO_ROOT / "native" / "build" / "x86_64" / "pulsebudget_engine"
    auto_deploy: bool = True
    execution_margin_s: float = Field(30.0, ge=5, le=600)
    cancel_grace_s: float = Field(5.0, ge=0.5, le=60)

    # --- Workload limits (backend-side, stricter than the engine) -------
    max_rate: float = Field(100000.0, ge=1, le=200000)
    max_duration_ms: int = Field(60000, ge=100, le=120000)
    max_total_pulses: int = Field(2_000_000, ge=1, le=5_000_000)
    max_pulse_priority: int = Field(63, ge=1, le=255)
    max_thread_priority: int = Field(63, ge=1, le=255)

    # --- Synthetic preview (clearly labelled, never real measurements) --
    enable_synthetic_preview: bool = False
    synthetic_time_scale: float = Field(0.25, gt=0, le=1.0)

    @field_validator("remote_dir")
    @classmethod
    def _check_remote_dir(cls, v: str) -> str:
        if not _REMOTE_PATH_RE.match(v) or ".." in v.split("/") or v.endswith("/"):
            raise ValueError("remote_dir must be an absolute POSIX path of [A-Za-z0-9_./-] without '..'")
        return v

    @field_validator("qnx_host")
    @classmethod
    def _check_host(cls, v: Optional[str]) -> Optional[str]:
        if v in (None, ""):
            return None
        if not _HOST_RE.match(v):
            raise ValueError("qnx_host contains invalid characters")
        return v

    @field_validator("qnx_user")
    @classmethod
    def _check_user(cls, v: Optional[str]) -> Optional[str]:
        if v in (None, ""):
            return None
        if not _USER_RE.match(v):
            raise ValueError("qnx_user contains invalid characters")
        return v

    @field_validator("ssh_mac_algs")
    @classmethod
    def _check_mac_algs(cls, v: Optional[str]) -> Optional[str]:
        if v in (None, ""):
            return None
        algs = [a.strip() for a in v.split(",") if a.strip()]
        if not algs or not all(_ALG_RE.match(a) for a in algs):
            raise ValueError("ssh_mac_algs must be a comma-separated list of algorithm names")
        return ",".join(algs)

    @property
    def mac_alg_list(self) -> list[str]:
        return self.ssh_mac_algs.split(",") if self.ssh_mac_algs else []

    @property
    def qnx_configured(self) -> bool:
        return bool(self.qnx_host and self.qnx_user)

    @property
    def remote_engine_path(self) -> str:
        return f"{self.remote_dir}/pulsebudget_engine"

    @property
    def experiments_dir(self) -> Path:
        return self.data_dir / "experiments"


@lru_cache
def get_settings() -> Settings:
    return Settings()
