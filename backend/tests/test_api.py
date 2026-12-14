"""API endpoint tests using a fake executor (synthetic results)."""

import json

from app.models.common import ErrorBody
from app.services.executors import ExecutionOutcome
from tests.conftest import SMALL_CONFIG, wait_terminal


def create(client, **body):
    payload = {"name": "t", "config": SMALL_CONFIG, **body}
    return client.post("/api/tests", json=payload)


def test_health(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok" and body["qnx_configured"] is False and body["active_experiment_id"] is None


def test_scenarios(client):
    r = client.get("/api/scenarios")
    assert r.status_code == 200
    items = r.json()["items"]
    ids = {s["id"] for s in items}
    assert {"automotive_sensor_bursts", "industrial_machine_events", "robotics_control_notifications",
            "periodic_timer_notifications", "high_load_ramp", "custom"} <= ids
    assert all("Illustrative" in s["disclaimer"] for s in items)
    assert client.get("/api/scenarios/custom").status_code == 200
    assert client.get("/api/scenarios/nope").json()["error"]["code"] == "not_found"


def test_full_lifecycle(client, fake_executor):
    r = create(client)
    assert r.status_code == 201, r.text
    exp = r.json()
    assert exp["status"] == "queued" and exp["data_source"] == "qnx_native_engine"
    done = wait_terminal(client, exp["id"])
    assert done["status"] == "completed"
    assert done["summary"]["attempted"] > 0
    assert fake_executor.calls and fake_executor.calls[0][0] == exp["id"]

    lst = client.get("/api/tests").json()
    assert lst["total"] == 1 and lst["items"][0]["id"] == exp["id"]
    assert client.get("/api/tests", params={"status": "failed"}).json()["total"] == 0

    m = client.get(f"/api/tests/{exp['id']}/metrics")
    assert m.status_code == 200
    mb = m.json()
    assert set(mb) >= {"measured", "derived", "estimates", "limitations", "intervals"}

    adv = client.get(f"/api/tests/{exp['id']}/advisor").json()
    assert adv["recommendations"] and "not guarantees" in adv["disclaimer"]

    rep = client.get(f"/api/tests/{exp['id']}/replay").json()
    assert rep["frames"] and any(e["type"] == "state" for e in rep["events"])

    # SSE replay of a finished experiment ends with 'end'.
    with client.stream("GET", f"/api/tests/{exp['id']}/events") as s:
        text = "".join(s.iter_text())
    events = [json.loads(line[6:]) for line in text.splitlines() if line.startswith("data: ")]
    types = [e["type"] for e in events]
    assert types[0] == "state" and types[-1] == "end"
    assert "progress" in types and "result" in types
    seqs = [e["seq"] for e in events]
    assert seqs == sorted(seqs)

    # Last-Event-ID resumes after the given event.
    with client.stream("GET", f"/api/tests/{exp['id']}/events", headers={"Last-Event-ID": str(seqs[-3])}) as s:
        text2 = "".join(s.iter_text())
    assert len([l for l in text2.splitlines() if l.startswith("data: ")]) == 2

    for fmt in ("json", "html"):
        rr = client.get(f"/api/reports/{exp['id']}", params={"format": fmt})
        assert rr.status_code == 200
    for table in ("summary", "intervals", "samples"):
        rr = client.get(f"/api/reports/{exp['id']}", params={"format": "csv", "table": table, "download": True})
        assert rr.status_code == 200 and rr.headers["content-type"].startswith("text/csv")
        assert "attachment" in rr.headers["content-disposition"]

    assert client.delete(f"/api/tests/{exp['id']}").status_code == 204
    assert client.get(f"/api/tests/{exp['id']}").status_code == 404


def test_only_one_active_experiment(client, fake_executor):
    fake_executor.block_until_cancel = True
    first = create(client).json()
    second = create(client)
    assert second.status_code == 409
    assert second.json()["error"]["code"] == "experiment_active"
    assert second.json()["error"]["details"]["active_experiment_id"] == first["id"]
    # Cannot delete or deploy while active.
    assert client.delete(f"/api/tests/{first['id']}").status_code == 409
    assert client.post("/api/qnx/deploy").status_code == 409

    r = client.post(f"/api/tests/{first['id']}/cancel")
    assert r.status_code == 202
    done = wait_terminal(client, first["id"])
    assert done["status"] == "cancelled"
    assert create(client).status_code == 201  # slot released


def test_cancel_errors(client):
    exp = create(client).json()
    wait_terminal(client, exp["id"])
    r = client.post(f"/api/tests/{exp['id']}/cancel")
    assert r.status_code == 409 and r.json()["error"]["code"] == "not_cancellable"
    assert client.post(f"/api/tests/{'f' * 32}/cancel").status_code == 404


def test_executor_failure_marks_failed(client, fake_executor):
    fake_executor.outcome_override = ExecutionOutcome(error=ErrorBody(code="connection_refused", message="refused"))
    exp = create(client).json()
    done = wait_terminal(client, exp["id"])
    assert done["status"] == "failed" and done["error"]["code"] == "connection_refused"
    r = client.get(f"/api/tests/{exp['id']}/metrics")
    assert r.status_code == 409 and r.json()["error"]["code"] == "no_result"
    # Report still renders without results.
    assert client.get(f"/api/reports/{exp['id']}", params={"format": "html"}).status_code == 200


def test_executor_crash_marks_failed(client, fake_executor):
    fake_executor.error = RuntimeError("boom")
    exp = create(client).json()
    done = wait_terminal(client, exp["id"])
    assert done["status"] == "failed" and done["error"]["code"] == "internal_error"


def test_engine_error_status_marks_failed(client, fake_executor):
    from app.models.experiment import ExperimentConfig
    from app.services.synthetic import generate_synthetic_result
    res = generate_synthetic_result("x" * 32, ExperimentConfig(**SMALL_CONFIG))
    res["status"] = "error"
    res["error"] = {"stage": "ChannelCreate", "errno": 11, "errno_name": "EAGAIN", "message": "no channel"}
    fake_executor.result_override = res
    exp = create(client).json()
    done = wait_terminal(client, exp["id"])
    assert done["status"] == "failed" and done["error"]["code"] == "engine_error"
    assert "ChannelCreate" in done["error"]["message"]


def test_validation_errors(client):
    r = client.post("/api/tests", json={"config": {"rate": 0}})
    assert r.status_code == 422 and r.json()["error"]["code"] == "validation_error"
    r = client.post("/api/tests", json={"config": {**SMALL_CONFIG, "evil": 1}})
    assert r.status_code == 422
    r = client.post("/api/tests", json={"name": "no config"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "missing_config"
    r = client.post("/api/tests", json={"config": {**SMALL_CONFIG, "rate": 150000, "duration_ms": 1000}})
    assert r.status_code == 422 and r.json()["error"]["code"] == "workload_limit"
    r = client.post("/api/tests", json={"scenario_id": "unknown_scenario"})
    assert r.status_code == 404


def test_scenario_preset_used_when_config_omitted(client):
    r = client.post("/api/tests", json={"scenario_id": "periodic_timer_notifications"})
    assert r.status_code == 201
    assert r.json()["config"]["rate"] == 100
    wait_terminal(client, r.json()["id"])


def test_invalid_ids_and_traversal(client):
    for bad in ("..%2F..%2Fetc", "ABCDEF", "g" * 32, "1" * 33):
        r = client.get(f"/api/tests/{bad}")
        assert r.status_code in (400, 404)
    r = client.get("/api/tests/" + "a" * 32)
    assert r.status_code == 404 and r.json()["error"]["code"] == "not_found"


def test_synthetic_mode_gated(client, settings):
    settings.enable_synthetic_preview = False
    r = create(client, execution_mode="synthetic_preview")
    assert r.status_code == 403 and r.json()["error"]["code"] == "synthetic_disabled"
    settings.enable_synthetic_preview = True
    r = create(client, execution_mode="synthetic_preview")
    assert r.status_code == 201 and r.json()["data_source"] == "synthetic"
    done = wait_terminal(client, r.json()["id"])
    assert done["status"] == "completed"
    html = client.get(f"/api/reports/{r.json()['id']}", params={"format": "html"}).text
    assert "SYNTHETIC" in html


def test_compare_endpoint(client):
    a = create(client).json()
    wait_terminal(client, a["id"])
    b = create(client, config={**SMALL_CONFIG, "rate": 2000}).json()
    wait_terminal(client, b["id"])
    r = client.post("/api/compare", json={"baseline_id": a["id"], "candidate_ids": [b["id"]]})
    assert r.status_code == 200, r.text
    comp = r.json()["comparisons"][0]
    assert comp["candidate_id"] == b["id"]
    assert any(d["field"] == "rate" for d in comp["config_differences"])
    assert {m["metric"] for m in comp["metrics"]} >= {"send_rate", "latency_p99_us", "delivery_ratio"}
    r = client.post("/api/compare", json={"baseline_id": a["id"], "candidate_ids": [a["id"]]})
    assert r.status_code == 422
    r = client.post("/api/compare", json={"baseline_id": a["id"], "candidate_ids": ["../x"]})
    assert r.status_code == 422


def test_qnx_endpoints_not_configured(client):
    st = client.get("/api/qnx/status").json()
    assert st["configured"] is False and st["reachable"] is False
    assert st["diagnostics"][0]["code"] == "not_configured"
    r = client.get("/api/qnx/info")
    assert r.status_code == 503 and r.json()["error"]["code"] == "not_configured"


def test_cors_restricted(client):
    r = client.options("/api/health", headers={"Origin": "http://evil.example", "Access-Control-Request-Method": "GET"})
    assert "access-control-allow-origin" not in r.headers
    r = client.options("/api/health", headers={"Origin": "http://localhost:5173",
                                               "Access-Control-Request-Method": "GET"})
    assert r.headers.get("access-control-allow-origin") == "http://localhost:5173"


def test_openapi_lists_required_endpoints(client):
    paths = client.get("/openapi.json").json()["paths"]
    required = {
        ("get", "/api/health"), ("get", "/api/qnx/status"), ("get", "/api/qnx/info"), ("post", "/api/tests"),
        ("get", "/api/tests"), ("get", "/api/tests/{exp_id}"), ("get", "/api/tests/{exp_id}/metrics"),
        ("get", "/api/tests/{exp_id}/events"), ("post", "/api/tests/{exp_id}/cancel"),
        ("get", "/api/tests/{exp_id}/advisor"), ("post", "/api/compare"), ("get", "/api/scenarios"),
        ("get", "/api/reports/{exp_id}"), ("get", "/api/tests/{exp_id}/replay"), ("delete", "/api/tests/{exp_id}"),
    }
    present = {(m, p) for p, ops in paths.items() for m in ops}
    assert required <= present


def test_interrupted_experiments_recovered_on_startup(settings, fake_executor):
    from fastapi.testclient import TestClient
    from app.main import create_app
    from app.models.common import DataSource, ExecutionMode, ExperimentStatus
    from app.models.experiment import ExperimentConfig, ExperimentRecord
    from app.services.container import build_services
    from app.utils.timeutil import utcnow

    services = build_services(settings, qnx_executor=fake_executor)
    now = utcnow()
    services.store.save(ExperimentRecord(id="b" * 32, name="stale", status=ExperimentStatus.running,
                                         execution_mode=ExecutionMode.qnx, data_source=DataSource.qnx_native_engine,
                                         config=ExperimentConfig(), created_at=now, updated_at=now))
    with TestClient(create_app(settings, services=services)) as c:
        body = c.get("/api/tests/" + "b" * 32).json()
        assert body["status"] == "failed" and body["error"]["code"] == "interrupted"


def _safety_stopped_result(reason="max_outstanding_limit"):
    from app.models.experiment import ExperimentConfig
    from app.services.synthetic import generate_synthetic_result
    res = generate_synthetic_result("x" * 32, ExperimentConfig(**SMALL_CONFIG))
    c = res["counts"]
    c["safety_stop"] = reason
    return res


def test_safety_stop_is_its_own_status_not_completed(client, fake_executor):
    fake_executor.result_override = _safety_stopped_result()
    exp = create(client).json()
    done = wait_terminal(client, exp["id"])
    assert done["status"] == "safety_stopped" and done["error"] is None
    assert done["summary"]["stop_reason"] == "max_outstanding_limit"
    assert done["summary"]["overall_send_rate"] is None  # the configured window did not run to the end
    assert client.get("/api/tests", params={"status": "safety_stopped"}).json()["total"] == 1
    assert client.get("/api/tests", params={"status": "completed"}).json()["total"] == 0
    m = client.get(f"/api/tests/{exp['id']}/metrics").json()
    assert m["status"] == "safety_stopped" and m["derived"]["stop_reason"] == "max_outstanding_limit"
    # Exports carry the classification too.
    rid = exp["id"]
    assert client.get(f"/api/reports/{rid}", params={"format": "json"}).json()["experiment"]["status"] == "safety_stopped"
    csv_text = client.get(f"/api/reports/{rid}", params={"format": "csv", "table": "summary"}).text
    assert "status,safety_stopped,record" in csv_text and "derived.stop_reason,max_outstanding_limit" in csv_text
    html = client.get(f"/api/reports/{rid}", params={"format": "html"}).text
    assert "Safety stop" in html and "max_outstanding_limit" in html and "<strong>completed</strong>" not in html


def test_pulse_cap_counts_as_a_safety_stop(client, fake_executor):
    res = _safety_stopped_result()
    res["counts"]["safety_stop"] = None
    res["counts"]["pulse_cap_reached"] = True
    fake_executor.result_override = res
    done = wait_terminal(client, create(client).json()["id"])
    assert done["status"] == "safety_stopped" and done["summary"]["stop_reason"] == "pulse_cap_reached"


def test_cancel_wins_over_safety_stop(client, fake_executor):
    from app.services.executors import ExecutionOutcome
    fake_executor.outcome_override = ExecutionOutcome(result=_safety_stopped_result(), cancelled=True, exit_code=4)
    done = wait_terminal(client, create(client).json()["id"])
    assert done["status"] == "cancelled"


def test_stored_safety_stopped_record_is_reclassified_on_startup(settings, fake_executor):
    """Records saved by earlier versions said 'completed' for safety-stopped runs and lacked the newer summary
    fields; startup fixes both from the stored result without touching the result itself."""
    import json
    from fastapi.testclient import TestClient
    from app.main import create_app
    from app.models.common import DataSource, ExecutionMode, ExperimentStatus
    from app.models.experiment import ExperimentConfig, ExperimentRecord, ExperimentSummaryMetrics
    from app.services.container import build_services
    from app.utils.timeutil import utcnow

    services = build_services(settings, qnx_executor=fake_executor)
    now = utcnow()
    res = _safety_stopped_result()
    legacy = ExperimentSummaryMetrics(attempted=res["counts"]["attempted"], delivery_ratio=1.0)
    for exp_id, result in (("c" * 32, res), ("d" * 32, _safety_stopped_result(None))):
        services.store.save(ExperimentRecord(id=exp_id, name="legacy", status=ExperimentStatus.completed,
                                             execution_mode=ExecutionMode.qnx,
                                             data_source=DataSource.qnx_native_engine, config=ExperimentConfig(),
                                             created_at=now, updated_at=now, has_result=True, summary=legacy,
                                             engine_status="completed"))
        services.store.save_result(exp_id, result)
    before = json.dumps(services.store.get_result("c" * 32), sort_keys=True)
    with TestClient(create_app(settings, services=services)) as c:
        stopped = c.get("/api/tests/" + "c" * 32).json()
        normal = c.get("/api/tests/" + "d" * 32).json()
    assert stopped["status"] == "safety_stopped" and stopped["summary"]["stop_reason"] == "max_outstanding_limit"
    assert normal["status"] == "completed" and normal["summary"]["stop_reason"] is None
    assert normal["summary"]["end_to_end_ratio"] is not None and normal["summary"]["overall_send_rate"] is not None
    assert json.dumps(services.store.get_result("c" * 32), sort_keys=True) == before
    assert services.reconcile_results() == 0  # idempotent
