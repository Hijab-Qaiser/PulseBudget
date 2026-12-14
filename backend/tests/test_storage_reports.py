import json
import os

import pytest

from app.models.common import DataSource, ExecutionMode, ExperimentStatus
from app.models.experiment import ExperimentConfig, ExperimentRecord
from app.services.metrics import build_metrics
from app.services.reports import csv_report, html_report, json_report
from app.services.storage import ExperimentStore
from app.services.synthetic import SYNTHETIC_LABEL, generate_synthetic_result
from app.utils.atomic_io import write_json_atomic
from app.utils.errors import AppError
from app.utils.timeutil import utcnow


def rec(exp_id="c" * 32, name="exp", source=DataSource.qnx_native_engine):
    now = utcnow()
    return ExperimentRecord(id=exp_id, name=name, status=ExperimentStatus.completed, execution_mode=ExecutionMode.qnx,
                            data_source=source, config=ExperimentConfig(), created_at=now, updated_at=now)


def test_atomic_write_replaces_and_leaves_no_temp(tmp_path):
    p = tmp_path / "x.json"
    write_json_atomic(p, {"a": 1})
    write_json_atomic(p, {"a": 2})
    assert json.loads(p.read_text()) == {"a": 2}
    assert os.listdir(tmp_path) == ["x.json"]


def test_atomic_write_failure_keeps_old_file(tmp_path):
    p = tmp_path / "x.json"
    write_json_atomic(p, {"a": 1})
    with pytest.raises(ValueError):
        write_json_atomic(p, {"bad": float("nan")})  # allow_nan=False
    assert json.loads(p.read_text()) == {"a": 1}
    assert os.listdir(tmp_path) == ["x.json"]


def test_store_roundtrip_and_listing(tmp_path):
    store = ExperimentStore(tmp_path)
    r = rec()
    store.save(r)
    store.save_result(r.id, {"k": 1})
    store.save_events(r.id, [{"seq": 1}])
    assert store.get(r.id).name == "exp"
    assert store.get_result(r.id) == {"k": 1}
    assert store.get_events(r.id) == [{"seq": 1}]
    # corrupt and foreign entries are skipped in listings
    (tmp_path / ("d" * 32)).mkdir()
    (tmp_path / ("d" * 32) / "experiment.json").write_text("{broken")
    (tmp_path / "not-an-id").mkdir()
    assert [x.id for x in store.list()] == [r.id]
    store.delete(r.id)
    assert not store.exists(r.id)
    with pytest.raises(AppError) as e:
        store.get(r.id)
    assert e.value.status_code == 404


@pytest.mark.parametrize("bad", ["../../etc", "..", "C" * 32, "a" * 31, "a/b", "", "a" * 32 + "/.."])
def test_store_rejects_traversal(tmp_path, bad):
    store = ExperimentStore(tmp_path)
    with pytest.raises(AppError) as e:
        store.get(bad)
    assert e.value.status_code == 400


def test_reports_escape_and_label(settings):
    r = rec(name="<script>alert(1)</script>", source=DataSource.synthetic)
    res = generate_synthetic_result(r.id, r.config)
    m = build_metrics(r, res)
    html = html_report(r, m, None, res)
    assert "<script>alert(1)</script>" not in html
    assert "&lt;script&gt;" in html
    assert SYNTHETIC_LABEL in html

    bundle = json_report(r, m, None, res, [])
    assert bundle["data_source"] == "synthetic" and bundle["synthetic_notice"] == SYNTHETIC_LABEL
    json.dumps(bundle)  # serialisable


def test_html_report_lists_engine_version_once(settings):
    # The engine's environment block already carries engine_version (as on the real QNX guest).
    r = rec()
    r.engine_version = "1.0.0"
    res = generate_synthetic_result(r.id, r.config)
    res["environment"] = {"sysname": "QNX", "engine_version": "1.0.0"}
    html = html_report(r, build_metrics(r, res), None, res)
    assert html.count("<th>engine_version</th>") == 1
    res["environment"] = {"sysname": "QNX"}  # older results without it still show the version
    assert html_report(r, build_metrics(r, res), None, res).count("<th>engine_version</th>") == 1


def test_csv_reports(settings):
    r = rec(name="=cmd|' /C calc'!A0")
    res = generate_synthetic_result(r.id, r.config)
    m = build_metrics(r, res)
    summary = csv_report("summary", r, m, res)
    assert "'=cmd" in summary  # formula injection neutralised
    intervals = csv_report("intervals", r, m, res).splitlines()
    assert intervals[0].startswith("index,start_offset_ns")
    assert len(intervals) == len(res["intervals"]) + 1
    samples = csv_report("samples", r, m, res).splitlines()
    assert samples[0] == "seq,send_offset_ns,recv_offset_ns,send_errno,latency_ns"
    with pytest.raises(ValueError):
        csv_report("nope", r, m, res)


def test_csv_without_result():
    r = rec()
    assert csv_report("intervals", r, None, None).strip().startswith("index")
