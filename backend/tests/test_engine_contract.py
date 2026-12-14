"""Contract tests: the backend must ingest the exact document the native
engine writes. Fixtures come from the real engine.cpp compiled against a host
shim (see tests/fixtures/contract/README.md) - NOT QNX measurements."""

import pytest

from app.models.common import DataSource, ExecutionMode, ExperimentStatus
from app.models.engine_result import EngineResult
from app.models.experiment import ExperimentConfig, ExperimentRecord
from app.services.advisor import advise
from app.services.executors import parse_engine_output
from app.services.metrics import build_metrics
from app.utils.timeutil import utcnow
from tests.conftest import FIXTURES as FIXTURE_DIR, load_fixture

FIXTURES = ["shim_constant.json", "shim_pool_overload.json", "shim_ramp.json"]


def record_for(doc) -> ExperimentRecord:
    c = doc["config"]
    cfg_fields = {k: c[k] for k in ExperimentConfig.model_fields if k in c}
    if c["pattern"] != "ramp":
        cfg_fields["ramp_start_rate"] = None
    now = utcnow()
    return ExperimentRecord(
        id="a" * 32, name="contract", status=ExperimentStatus.completed, execution_mode=ExecutionMode.qnx,
        data_source=DataSource.qnx_native_engine, config=ExperimentConfig(**cfg_fields), created_at=now,
        updated_at=now, environment=doc["environment"], engine_version=doc["engine_version"],
        engine_status=doc["status"], has_result=True,
    )


@pytest.mark.parametrize("name", FIXTURES)
def test_fixture_matches_schema(name):
    doc = load_fixture(name)
    # Guards: host-shim output, labelled so it can never pass as a QNX measurement.
    assert doc["environment"]["sysname"] == "HOST-SHIM"
    assert doc["data_source"] == "host_shim_test_fixture"
    assert "NOT a QNX measurement" in doc["provenance"]
    parsed = EngineResult.model_validate(doc)
    assert parsed.schema_version == 1
    c = parsed.counts
    # Engine accounting invariants.
    assert c.attempted == c.sent_ok + c.send_failed
    assert c.sent_ok == c.received + c.not_observed_before_drain_timeout
    assert parsed.latency_ns.count == c.received
    assert sum(iv.attempted for iv in parsed.intervals) == c.attempted
    assert sum(iv.received for iv in parsed.intervals) == c.received
    assert sum(parsed.histogram.counts) == c.received
    if parsed.latency_ns.count:
        ln = parsed.latency_ns
        assert ln.min <= ln.p50 <= ln.p95 <= ln.p99 <= ln.max


@pytest.mark.parametrize("name", FIXTURES)
def test_parse_engine_output_accepts_raw_text(name):
    raw = (FIXTURE_DIR / name).read_text(encoding="utf-8")
    doc, err = parse_engine_output(raw)
    assert err is None and doc["run_id"]
    # The QNX executor path refuses it: host fixtures must never be stored as measurements.
    doc, err = parse_engine_output(raw, require_qnx=True)
    assert doc is None and err.code == "unexpected_data_source"


@pytest.mark.parametrize("name", FIXTURES)
def test_metrics_and_advisor_on_engine_output(name, settings):
    doc = load_fixture(name)
    rec = record_for(doc)
    m = build_metrics(rec, doc)
    assert m.measured.received == doc["counts"]["received"]
    rep = advise(rec, m, settings, history=[])
    assert any(r.id == "follow_up" for r in rep.recommendations)


def test_pool_overload_fixture_triggers_pool_and_rate_advice(settings):
    """The shim models what real QNX 8.0 did when a private pool ran out: MsgSendPulse() returned -1/EAGAIN and
    the pulse was not queued, so nothing is lost silently (not_observed stays 0) and notifications are
    rate-limited by rearm_threshold (fewer posts than rejections)."""
    doc = load_fixture("shim_pool_overload.json")
    rec = record_for(doc)
    m = build_metrics(rec, doc)
    eagain = sum(e["count"] for e in m.measured.send_errors if e["name"] == "EAGAIN")
    assert m.measured.send_failed == eagain > 0
    assert m.measured.not_observed_before_drain_timeout == 0
    assert 0 < m.measured.pool_exhaustion_notifications < eagain
    assert m.derived.delivery_ratio == 1.0 and m.derived.end_to_end_ratio < 1.0
    first_fail = min(r[0] for r in doc["samples"]["rows"] if r[3] == 11)
    assert first_fail >= doc["channel"]["pulse_pool"]["num_pulses"]  # nothing rejected before the pool can be full
    ids = {r.id for r in advise(rec, m, settings, history=[]).recommendations}
    assert {"pool_capacity", "reduce_rate", "receiver_bottleneck"} <= ids
    assert "queue_resources" not in ids  # EAGAIN here is the private pool's limit, not the global pool's


def test_parse_engine_output_rejects_bad_documents():
    assert parse_engine_output("")[1].code == "no_engine_output"
    assert parse_engine_output("not json")[1].code == "invalid_engine_output"
    doc = load_fixture("shim_constant.json")
    doc["schema_version"] = 99
    import json
    assert parse_engine_output(json.dumps(doc))[1].code == "invalid_engine_output"
    doc = load_fixture("shim_constant.json")
    del doc["counts"]
    assert parse_engine_output(json.dumps(doc))[1].code == "invalid_engine_output"
