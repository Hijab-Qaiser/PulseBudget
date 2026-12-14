"""Deployment-specific workload limits (stricter than the engine's absolute
bounds) and translation of a validated config into engine arguments.

The engine command line is built ONLY from validated, typed values; every
argument is shell-quoted. No user-provided free text reaches the remote
shell."""

from __future__ import annotations

import shlex

from ..config import Settings
from ..models.experiment import ExperimentConfig
from ..utils.errors import AppError
from ..utils.ids import is_valid_experiment_id


def enforce_limits(cfg: ExperimentConfig, settings: Settings) -> None:
    problems: list[str] = []
    if cfg.rate > settings.max_rate:
        problems.append(f"rate {cfg.rate} exceeds the configured maximum {settings.max_rate}")
    if cfg.ramp_start_rate is not None and cfg.ramp_start_rate > settings.max_rate:
        problems.append(f"ramp_start_rate {cfg.ramp_start_rate} exceeds the configured maximum {settings.max_rate}")
    if cfg.duration_ms > settings.max_duration_ms:
        problems.append(f"duration_ms {cfg.duration_ms} exceeds the configured maximum {settings.max_duration_ms}")
    if cfg.max_pulses > settings.max_total_pulses:
        problems.append(f"max_pulses {cfg.max_pulses} exceeds the configured maximum {settings.max_total_pulses}")
    if cfg.pulse_priority > settings.max_pulse_priority:
        problems.append(
            f"pulse_priority {cfg.pulse_priority} exceeds the configured maximum {settings.max_pulse_priority}"
        )
    for name in ("sender_thread_priority", "receiver_thread_priority"):
        v = getattr(cfg, name)
        if v > settings.max_thread_priority:
            problems.append(f"{name} {v} exceeds the configured maximum {settings.max_thread_priority}")
    intervals = (cfg.duration_ms + cfg.drain_timeout_ms) / cfg.interval_ms
    if intervals > 20000:
        problems.append("interval_ms is too small for this duration (more than 20000 intervals)")
    if problems:
        raise AppError(422, "workload_limit", "experiment exceeds configured workload limits", problems)


def build_engine_argv(cfg: ExperimentConfig, run_id: str, settings: Settings, progress_ms: int = 500) -> list[str]:
    if not is_valid_experiment_id(run_id):
        raise ValueError("invalid run id")

    def num(v: float) -> str:
        # Integers for whole values; otherwise fixed-point without exponent.
        return str(int(v)) if float(v).is_integer() else f"{v:.6f}".rstrip("0").rstrip(".")

    argv = [
        settings.remote_engine_path,
        "--run-id", run_id,
        "--pattern", cfg.pattern,
        "--rate", num(cfg.rate),
        "--duration-ms", str(cfg.duration_ms),
        "--burst-size", str(cfg.burst_size),
        "--priority", str(cfg.pulse_priority),
        "--receiver-delay-us", str(cfg.receiver_delay_us),
        "--deadline-us", str(cfg.deadline_us),
        "--drain-timeout-ms", str(cfg.drain_timeout_ms),
        "--receive-timeout-ms", str(cfg.receive_timeout_ms),
        "--interval-ms", str(cfg.interval_ms),
        "--max-pulses", str(cfg.max_pulses),
        "--max-outstanding", str(cfg.max_outstanding),
        "--eagain-abort", str(cfg.eagain_abort),
        "--pool-size", str(cfg.pool_size),
        "--sender-thread-priority", str(cfg.sender_thread_priority),
        "--receiver-thread-priority", str(cfg.receiver_thread_priority),
        "--sample-limit", str(cfg.sample_limit),
        "--pacing", cfg.pacing,
        "--progress-ms", str(progress_ms),
        "--pid-file", remote_pid_path(run_id, settings),
    ]
    if cfg.pattern == "ramp" and cfg.ramp_start_rate is not None:
        argv += ["--ramp-start-rate", num(cfg.ramp_start_rate)]
    if cfg.pool_size > 0 and cfg.pool_rearm > 0:
        argv += ["--pool-rearm", str(cfg.pool_rearm)]
    if cfg.fixed_priority:
        argv.append("--fixed-priority")
    return argv


def remote_pid_path(run_id: str, settings: Settings) -> str:
    if not is_valid_experiment_id(run_id):
        raise ValueError("invalid run id")
    return f"{settings.remote_dir}/{run_id}.pid"


def to_command(argv: list[str]) -> str:
    return " ".join(shlex.quote(a) for a in argv)


def execution_timeout_s(cfg: ExperimentConfig, settings: Settings) -> float:
    return (cfg.duration_ms + cfg.drain_timeout_ms) / 1000.0 + settings.execution_margin_s
