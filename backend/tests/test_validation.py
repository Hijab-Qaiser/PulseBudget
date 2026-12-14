import shlex

import pytest
from pydantic import ValidationError

from app.models.experiment import ExperimentConfig, ExperimentCreate
from app.services.validation import build_engine_argv, enforce_limits, execution_timeout_s, to_command
from app.utils.errors import AppError

RUN_ID = "0123456789abcdef0123456789abcdef"


@pytest.mark.parametrize("field,value", [
    ("rate", 0), ("rate", 200001), ("duration_ms", 99), ("duration_ms", 120001), ("pulse_priority", 0),
    ("pulse_priority", 256), ("receiver_delay_us", -1), ("receiver_delay_us", 100001), ("deadline_us", 0),
    ("interval_ms", 9), ("burst_size", 0), ("pool_size", -1), ("sample_limit", 20001),
    ("receive_timeout_ms", 0), ("pattern", "sawtooth"), ("pacing", "busy"),
])
def test_config_bounds_rejected(field, value):
    with pytest.raises(ValidationError):
        ExperimentConfig(**{field: value})


def test_config_rejects_unknown_fields():
    with pytest.raises(ValidationError):
        ExperimentConfig(rate=10, shell="rm -rf /")


def test_ramp_requires_start_rate():
    with pytest.raises(ValidationError, match="ramp_start_rate"):
        ExperimentConfig(pattern="ramp", rate=1000)
    cfg = ExperimentConfig(pattern="ramp", ramp_start_rate=100, rate=1900, duration_ms=1000)
    assert cfg.target_average_rate == 1000
    assert cfg.expected_pulses == 1000


def test_pool_rearm_rules():
    with pytest.raises(ValidationError, match="pool_rearm requires"):
        ExperimentConfig(pool_rearm=5)
    with pytest.raises(ValidationError, match="pool_size \\+ 1"):
        ExperimentConfig(pool_size=10, pool_rearm=12)
    assert ExperimentConfig(pool_size=10, pool_rearm=11).pool_rearm == 11


def test_expected_pulses_bounded_by_max_pulses():
    with pytest.raises(ValidationError, match="exceeds max_pulses"):
        ExperimentConfig(rate=100000, duration_ms=60000, max_pulses=1000)
    with pytest.raises(ValidationError, match="fewer than one pulse"):
        ExperimentConfig(rate=1, duration_ms=500)


def test_create_request_validation():
    with pytest.raises(ValidationError):
        ExperimentCreate(name="")
    with pytest.raises(ValidationError):
        ExperimentCreate(scenario_id="../etc")
    with pytest.raises(ValidationError):
        ExperimentCreate(name="x" * 121)


def test_enforce_limits(settings):
    settings.max_rate = 5000
    settings.max_pulse_priority = 63
    with pytest.raises(AppError) as exc:
        enforce_limits(ExperimentConfig(rate=6000, pulse_priority=100, duration_ms=200), settings)
    assert exc.value.code == "workload_limit"
    assert len(exc.value.details) == 2
    enforce_limits(ExperimentConfig(rate=5000, pulse_priority=63, duration_ms=200), settings)


def test_argv_contains_only_validated_values(settings):
    cfg = ExperimentConfig(pattern="ramp", ramp_start_rate=10.5, rate=2000, duration_ms=1000, pool_size=128,
                           pool_rearm=64, fixed_priority=True, pacing="spin")
    argv = build_engine_argv(cfg, RUN_ID, settings)
    assert argv[0] == settings.remote_engine_path
    joined = " ".join(argv)
    assert "--ramp-start-rate 10.5" in joined
    assert "--rate 2000" in joined
    assert "--pool-rearm 64" in joined
    assert "--fixed-priority" in argv
    assert f"--pid-file {settings.remote_dir}/{RUN_ID}.pid" in joined
    # The quoted command round-trips through a POSIX shell parser unchanged.
    assert shlex.split(to_command(argv)) == argv


def test_argv_rejects_invalid_run_id(settings):
    with pytest.raises(ValueError):
        build_engine_argv(ExperimentConfig(), "abc; reboot", settings)


def test_to_command_quotes_metacharacters():
    cmd = to_command(["/x/engine", "--run-id", "a b;$(reboot)"])
    assert shlex.split(cmd) == ["/x/engine", "--run-id", "a b;$(reboot)"]
    assert "'a b;$(reboot)'" in cmd


def test_execution_timeout(settings):
    cfg = ExperimentConfig(duration_ms=2000, drain_timeout_ms=1000)
    assert execution_timeout_s(cfg, settings) == pytest.approx(3.0 + settings.execution_margin_s)


def test_settings_reject_bad_remote_dir(tmp_path):
    from app.config import Settings
    for bad in ("relative", "/tmp/../etc", "/tmp/x;rm", "/tmp/a b", "/tmp/"):
        with pytest.raises(ValidationError):
            Settings(_env_file=None, remote_dir=bad, data_dir=tmp_path)
    with pytest.raises(ValidationError):
        Settings(_env_file=None, qnx_host="host;rm", data_dir=tmp_path)
