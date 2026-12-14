"""Metrics, advisor and comparison logic on SYNTHETIC fixtures."""

import copy

import pytest

from app.models.common import DataSource, ExecutionMode, ExperimentStatus
from app.models.experiment import ExperimentConfig, ExperimentRecord
from app.services.advisor import advise, passes_criteria
from app.services.comparison import compare, metric_delta
from app.services.metrics import build_metrics, latency_trend_ratio, safe_div
from app.services.synthetic import generate_synthetic_result
from app.utils.timeutil import utcnow

QNX_ENV = {"sysname": "QNX", "release": "8.0.0", "machine": "x86pc", "num_cpus": 2, "clock_period_ns": 1000000}


def make(cfg: ExperimentConfig, *, mutate=None, exp_id="1" * 32, env=None,
         source=DataSource.qnx_native_engine, status=ExperimentStatus.completed):
    res = generate_synthetic_result(exp_id, cfg, seed=7)
    res["environment"] = dict(env or QNX_ENV)
    if mutate:
        mutate(res)
    now = utcnow()
    rec = ExperimentRecord(id=exp_id, name=exp_id[:4], status=status, execution_mode=ExecutionMode.qnx,
                           data_source=source, config=cfg, created_at=now, updated_at=now,
                           environment=res["environment"], engine_version="1.0.0", engine_status="completed",
                           has_result=True)
    return rec, build_metrics(rec, res), res


def clean(res):
    """Force an ideal, loss-free result."""
    c = res["counts"]
    c["send_failed"] = 0
    c["sent_ok"] = c["attempted"]
    c["received"] = c["attempted"]
    c["not_observed_before_drain_timeout"] = 0
    c["safety_stop"] = None
    res["send_errors"] = []
    res["deadline"]["violations"] = 0
    res["latency_ns"].update(p50=10000, p99=20000, max=30000)
    res["throughput"]["send_rate"] = res["throughput"]["target_average_rate"]
    res["throughput"]["receive_rate"] = res["throughput"]["target_average_rate"]
    res["outstanding"]["peak_observed"] = 3
    for iv in res["intervals"]:
        iv["peak_outstanding"] = 3
        iv["latency_p50_ns"] = 10000


def eagain(res):
    c = res["counts"]
    c["send_failed"] = 500
    c["sent_ok"] = c["attempted"] - 500
    c["received"] = c["sent_ok"] - 100
    c["not_observed_before_drain_timeout"] = 100
    res["send_errors"] = [{"errno": 11, "name": "EAGAIN", "message": "x", "count": 500}]


# -- metrics -------------------------------------------------------------

def test_safe_div():
    assert safe_div(1, 0) is None
    assert safe_div(None, 5) is None
    assert safe_div(1, None) is None
    assert safe_div(3, 4) == 0.75


def test_latency_trend_ratio():
    w = 3_000_000_000
    ivs = [{"start_offset_ns": i * 1_000_000_000, "latency_p50_ns": v} for i, v in enumerate([100, 200, 400])]
    assert latency_trend_ratio(ivs, w) == 4.0
    assert latency_trend_ratio([], w) is None
    assert latency_trend_ratio([{"start_offset_ns": 0, "latency_p50_ns": None}], w) is None


def test_metrics_zero_sent():
    cfg = ExperimentConfig(rate=1000, duration_ms=500)

    def zero(res):
        res["counts"].update(attempted=0, sent_ok=0, received=0, send_failed=0, not_observed_before_drain_timeout=0)
        res["latency_ns"] = {"count": 0}
        res["throughput"]["send_rate"] = None

    _, m, _ = make(cfg, mutate=zero)
    assert m.derived.delivery_ratio is None
    assert m.derived.send_failure_rate is None
    assert m.derived.tail_ratio_p99_p50 is None
    assert m.measured.latency_us.p50 is None


def test_estimates_labelled():
    _, m, _ = make(ExperimentConfig(rate=4000, duration_ms=500, receiver_delay_us=250))
    assert m.estimates.receiver_utilization_estimate == pytest.approx(1.0)
    assert m.estimates.receiver_capacity_estimate_pps == pytest.approx(4000.0)
    assert any("not measured" in n for n in m.estimates.notes)


# -- advisor -------------------------------------------------------------

def test_advisor_clean_run_suggests_doubling(settings):
    cfg = ExperimentConfig(rate=1000, duration_ms=1000)
    rec, m, _ = make(cfg, mutate=clean)
    assert passes_criteria(m)[0]
    rep = advise(rec, m, settings, history=[])
    ids = [r.id for r in rep.recommendations]
    assert "reduce_rate" not in ids and "queue_resources" not in ids
    follow = next(r for r in rep.recommendations if r.id == "follow_up")
    assert follow.suggested_config["rate"] == 2000
    assert rep.operating_range.highest_passing_rate == 1000


def test_advisor_eagain(settings):
    cfg = ExperimentConfig(rate=20000, duration_ms=1000)
    rec, m, _ = make(cfg, mutate=eagain)
    rep = advise(rec, m, settings, history=[])
    by_id = {r.id: r for r in rep.recommendations}
    assert by_id["queue_resources"].severity == "high"
    assert by_id["reduce_rate"].suggested_config["rate"] < 20000
    for r in rep.recommendations:
        assert r.evidence and r.reasoning and r.limitations
        text = (r.title + r.recommendation + r.reasoning).lower()
        assert "guaranteed" not in text and "production-ready" not in text and "is safe" not in text


def test_advisor_private_pool_eagain_is_attributed_to_the_pool(settings):
    # Measured on QNX 8.0: with a private pool and _NTO_CHO_CUSTOM_EVENT, MsgSendPulse() fails with EAGAIN
    # once the pool is full (nothing is dropped silently). That is the channel's own fixed limit, so the
    # global-pool advice ("consider a private pool", "not a fixed per-channel limit") must not appear.
    cfg = ExperimentConfig(rate=5000, duration_ms=1000, pool_size=100, receiver_delay_us=500)

    def pool_full(res):
        c = res["counts"]
        c.update(send_failed=3000, sent_ok=c["attempted"] - 3000, not_observed_before_drain_timeout=0, safety_stop=None)
        c["received"] = c["sent_ok"]
        res["send_errors"] = [{"errno": 11, "name": "EAGAIN", "message": "x", "count": 3000}]
        res["channel"]["pulse_pool"]["exhaustion_notifications"] = 1
        res["outstanding"]["peak_observed"] = 101

    rec, m, _ = make(cfg, mutate=pool_full)
    by_id = {r.id: r for r in advise(rec, m, settings, history=[]).recommendations}
    assert "queue_resources" not in by_id
    pool = by_id["pool_capacity"]
    assert any(e.metric == "eagain_count" and e.value == 3000 for e in pool.evidence)
    assert "EAGAIN" in pool.reasoning
    assert "reduce_rate" in by_id


def test_advisor_global_pool_eagain_keeps_queue_resources(settings):
    rec, m, _ = make(ExperimentConfig(rate=20000, duration_ms=1000), mutate=eagain)
    by_id = {r.id: r for r in advise(rec, m, settings, history=[]).recommendations}
    assert "queue_resources" in by_id and "pool_capacity" not in by_id


def test_advisor_no_operating_range_for_synthetic(settings):
    rec, m, _ = make(ExperimentConfig(rate=1000, duration_ms=1000), mutate=clean, source=DataSource.synthetic)
    rep = advise(rec, m, settings, history=[])
    assert rep.operating_range is None
    assert all(r.id != "operating_range" for r in rep.recommendations)


def test_advisor_receiver_bottleneck(settings):
    cfg = ExperimentConfig(rate=5000, duration_ms=1000, receiver_delay_us=300)
    rec, m, _ = make(cfg)
    ids = {r.id for r in advise(rec, m, settings, history=[]).recommendations}
    assert "receiver_bottleneck" in ids


def test_advisor_pool_headroom_and_single_cpu(settings):
    cfg = ExperimentConfig(rate=1000, duration_ms=1000, pool_size=1000)

    def m_(res):
        clean(res)
        res["environment"]["num_cpus"] = 1
        res["channel"]["pulse_pool"]["exhaustion_notifications"] = 0

    rec, m, _ = make(cfg, mutate=m_, env={**QNX_ENV, "num_cpus": 1})
    ids = {r.id for r in advise(rec, m, settings, history=[]).recommendations}
    assert {"pool_headroom", "single_cpu"} <= ids


def test_advisor_operating_range_and_bisection(settings):
    passing = [make(ExperimentConfig(rate=r, duration_ms=1000), mutate=clean, exp_id=f"{i:032x}")
               for i, r in enumerate([1000, 2000, 4000], start=1)]
    failing = make(ExperimentConfig(rate=8000, duration_ms=1000), mutate=eagain, exp_id=f"{9:032x}")
    other_env = make(ExperimentConfig(rate=16000, duration_ms=1000), mutate=clean, exp_id=f"{10:032x}",
                     env={**QNX_ENV, "num_cpus": 4})
    history = [(r, m) for r, m, _ in passing + [failing, other_env]]
    rec, m, _ = passing[2]
    rep = advise(rec, m, settings, history=history)
    rng = rep.operating_range
    assert rng.highest_passing_rate == 4000
    assert rng.lowest_failing_rate == 8000
    assert rng.comparable_experiments == 4  # other_env excluded
    assert "not a guarantee" in rng.statement
    follow = next(r for r in rep.recommendations if r.id == "follow_up")
    assert follow.suggested_config["rate"] == 6000


# -- comparison ----------------------------------------------------------

def test_metric_delta_edge_cases():
    d = metric_delta("x", "u", True, 0, 0, 1.0)
    assert d.verdict == "unchanged" and d.percent_change == 0
    d = metric_delta("x", "u", True, 0, 5, 1.0)
    assert d.percent_change is None and d.verdict == "improvement" and "undefined" in d.note
    d = metric_delta("lat", "us", False, 0, 5, 1.0)
    assert d.verdict == "regression"
    d = metric_delta("x", "u", True, None, 5, 1.0)
    assert d.verdict == "not_comparable" and d.absolute_change is None
    d = metric_delta("lat", "us", False, 100, 80, 1.0)
    assert d.verdict == "improvement" and d.percent_change == -20.0
    d = metric_delta("x", "u", True, 100, 100.5, 1.0)
    assert d.verdict == "unchanged"


def test_compare_warnings():
    a = make(ExperimentConfig(rate=1000, duration_ms=1000), mutate=clean, exp_id="a" * 32)
    b = make(ExperimentConfig(rate=2000, duration_ms=1000), mutate=clean, exp_id="b" * 32)
    c = make(ExperimentConfig(rate=1000, duration_ms=1000), mutate=clean, exp_id="c" * 32,
             source=DataSource.synthetic, env={"sysname": "SYNTHETIC"})
    d = make(ExperimentConfig(pattern="burst", rate=1000, duration_ms=2000, deadline_us=50), mutate=clean,
             exp_id="d" * 32)
    rep = compare((a[0], a[1]), [(b[0], b[1]), (c[0], c[1]), (d[0], d[1])], 1.0)
    cb, cc, cd = rep.comparisons
    assert cb.directly_comparable and [x.field for x in cb.config_differences] == ["rate"]
    assert not cc.directly_comparable and any("synthetic" in w for w in cc.warnings)
    assert any("environments" in w for w in cc.warnings)
    assert not cd.directly_comparable
    assert any("durations" in w for w in cd.warnings) and any("deadline" in w for w in cd.warnings)
    assert any("cannot be attributed" in w for w in cd.warnings)


# -- delivery vs end-to-end, and the three throughput figures ---------------

def test_delivery_among_accepted_differs_from_end_to_end_among_attempted():
    def all_accepted_delivered(res):
        c = res["counts"]
        c.update(attempted=10000, send_failed=5949, sent_ok=4051, received=4051,
                 not_observed_before_drain_timeout=0, safety_stop=None)
    _, m, _ = make(ExperimentConfig(rate=5000, duration_ms=2000), mutate=all_accepted_delivered)
    assert m.derived.delivery_ratio == 1.0  # every accepted pulse arrived ...
    assert m.derived.end_to_end_ratio == pytest.approx(0.4051)  # ... but most attempts never got in


def test_burst_active_window_rate_is_kept_and_overall_rate_uses_configured_window():
    """Two bursts of 5000 at 5000/s average over 2 s: the engine's send window ends after the second burst, so its
    send_rate (~9900/s) is an active-window figure. The overall rate over the configured window matches the target.
    Neither definition is changed; both are reported."""
    def two_bursts(res):
        c = res["counts"]
        c.update(attempted=10000, send_failed=0, sent_ok=10000, received=10000,
                 not_observed_before_drain_timeout=0, safety_stop=None, pulse_cap_reached=False)
        res["status"] = "completed"
        res["timing"]["send_window_target_ns"] = 2_000_000_000
        res["timing"]["send_window_actual_ns"] = 1_009_800_000
        res["throughput"]["send_rate"] = 10000 / 1.0098
    cfg = ExperimentConfig(pattern="burst", rate=5000, burst_size=5000, duration_ms=2000)
    _, m, _ = make(cfg, mutate=two_bursts)
    assert m.measured.send_rate == pytest.approx(9903, abs=1)  # unchanged engine definition
    assert m.derived.overall_send_rate == pytest.approx(5000.0)
    assert m.derived.overall_send_rate_vs_target == pytest.approx(1.0)
    assert m.measured.send_window_target_ms == 2000.0


def test_overall_rate_undefined_when_the_run_ended_early():
    def stopped(res):
        res["counts"]["safety_stop"] = "max_outstanding_limit"
    _, m, _ = make(ExperimentConfig(rate=5000, duration_ms=2000), mutate=stopped)
    assert m.derived.overall_send_rate is None and m.derived.stop_reason == "max_outstanding_limit"
    _, m, _ = make(ExperimentConfig(rate=5000, duration_ms=2000), mutate=lambda r: r.update(status="cancelled"))
    assert m.derived.overall_send_rate is None


def test_safety_stopped_run_fails_criteria_and_bounds_the_operating_range():
    def stopped(res):
        clean(res)
        res["counts"]["safety_stop"] = "max_outstanding_limit"
    ok_rec, ok_m, _ = make(ExperimentConfig(rate=1000, duration_ms=1000), mutate=clean, exp_id="a" * 32)
    st_rec, st_m, _ = make(ExperimentConfig(rate=4000, duration_ms=1000), mutate=stopped, exp_id="b" * 32,
                           status=ExperimentStatus.safety_stopped)
    passed, reasons = passes_criteria(st_m)
    assert not passed and reasons == ["safety stop: max_outstanding_limit"]
    from app.services.advisor import operating_range
    rng = operating_range(ok_rec, ok_m, [(st_rec, st_m)])
    assert rng.highest_passing_rate == 1000 and rng.lowest_failing_rate == 4000
