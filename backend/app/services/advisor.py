"""Smart Advisor: deterministic, explainable rules over measured results.

No AI services are used. Every recommendation lists the measurements it is
based on, the reasoning, and its limitations. The advisor never claims that
a configuration is safe or production-ready.
"""

from __future__ import annotations

import math
from typing import Any, Optional

from ..config import Settings
from ..models.analysis import AdvisorReport, Evidence, MetricsResponse, OperatingRange, Recommendation
from ..models.common import DataSource, ExperimentStatus
from ..models.experiment import ExperimentRecord
from ..utils.timeutil import utcnow

ADVISOR_VERSION = "1.0.0"

# Thresholds (documented in docs/ADVISOR.md).
DELIVERY_OK = 0.999
DEADLINE_RATIO_OK = 0.01
TAIL_RATIO_HIGH = 10.0
TREND_RATIO_HIGH = 3.0
UTIL_HIGH = 0.8
LATE_FRACTION_HIGH = 0.05
POOL_HEADROOM_FACTOR = 1.5

DISCLAIMER = (
    "Recommendations are derived from measurements of the tested environment only (possibly a QEMU virtual "
    "machine). They are starting points for further experiments, not guarantees of real-time behaviour, safety or "
    "production readiness."
)


def _r(v: Optional[float], nd: int = 4) -> Optional[float]:
    return None if v is None else round(float(v), nd)


def env_fingerprint(env: Optional[dict[str, Any]]) -> tuple:
    env = env or {}
    return (env.get("sysname"), env.get("release"), env.get("machine"), env.get("num_cpus"))


def passes_criteria(m: MetricsResponse) -> tuple[bool, list[str]]:
    reasons: list[str] = []
    if m.status not in (ExperimentStatus.completed, ExperimentStatus.safety_stopped):
        reasons.append(f"status {m.status.value}")
    if m.measured.send_failed > 0:
        reasons.append(f"{m.measured.send_failed} failed sends")
    if m.derived.delivery_ratio is None or m.derived.delivery_ratio < DELIVERY_OK:
        reasons.append(f"delivery ratio {_r(m.derived.delivery_ratio)} < {DELIVERY_OK}")
    if m.derived.deadline_violation_ratio is not None and m.derived.deadline_violation_ratio > DEADLINE_RATIO_OK:
        reasons.append(f"deadline violation ratio {_r(m.derived.deadline_violation_ratio)} > {DEADLINE_RATIO_OK}")
    if m.derived.stop_reason:
        reasons.append(f"safety stop: {m.derived.stop_reason}")
    return (not reasons), reasons


def _comparable(a: ExperimentRecord, b: ExperimentRecord) -> bool:
    ca, cb = a.config, b.config
    same = (ca.pattern == cb.pattern and ca.receiver_delay_us == cb.receiver_delay_us
            and ca.pulse_priority == cb.pulse_priority and ca.pool_size == cb.pool_size
            and ca.fixed_priority == cb.fixed_priority and ca.deadline_us == cb.deadline_us
            and ca.pacing == cb.pacing)
    if ca.pattern == "burst":
        same = same and ca.burst_size == cb.burst_size
    return same and a.data_source == b.data_source and env_fingerprint(a.environment) == env_fingerprint(b.environment)


def operating_range(record: ExperimentRecord, metrics: MetricsResponse,
                    history: list[tuple[ExperimentRecord, MetricsResponse]]) -> OperatingRange:
    pool = [(record, metrics)] + [(r, m) for r, m in history if r.id != record.id and _comparable(record, r)]
    passing = [(r, m) for r, m in pool if passes_criteria(m)[0]]
    # A safety-stopped run is a measured failure at its rate, so it bounds the range like any other failure.
    failing = [(r, m) for r, m in pool if not passes_criteria(m)[0]
               and m.status in (ExperimentStatus.completed, ExperimentStatus.safety_stopped)]
    hi_pass = max((r.config.target_average_rate for r, _ in passing), default=None)
    lo_fail_candidates = [r.config.target_average_rate for r, _ in failing
                          if hi_pass is None or r.config.target_average_rate > hi_pass]
    lo_fail = min(lo_fail_candidates, default=None)
    if hi_pass is None:
        statement = ("No comparable experiment met all criteria in this environment, so no operating range has been "
                     "observed yet.")
    else:
        statement = (f"Across {len(pool)} comparable run(s) in this environment, configurations like this one met all "
                     f"criteria at average rates up to {hi_pass:g} pulses/s")
        statement += (f"; the lowest failing rate above that was {lo_fail:g} pulses/s." if lo_fail is not None
                      else "; no failing rate above that has been tested.")
        statement += " This is an observed range for this environment only, not a guarantee."
    return OperatingRange(
        criteria={"status": "completed", "send_failed": 0, "delivery_ratio_min": DELIVERY_OK,
                  "deadline_violation_ratio_max": DEADLINE_RATIO_OK, "safety_stop": None,
                  "comparable_on": ["environment(sysname, release, machine, num_cpus)", "data_source", "pattern",
                                    "burst_size", "receiver_delay_us", "pulse_priority", "pool_size",
                                    "fixed_priority", "deadline_us", "pacing"]},
        comparable_experiments=len(pool), highest_passing_rate=hi_pass, lowest_failing_rate=lo_fail,
        passing_experiment_ids=[r.id for r, _ in passing], failing_experiment_ids=[r.id for r, _ in failing],
        statement=statement,
    )


def advise(record: ExperimentRecord, m: MetricsResponse, settings: Settings,
           history: Optional[list[tuple[ExperimentRecord, MetricsResponse]]] = None) -> AdvisorReport:
    cfg = record.config
    meas, der, est = m.measured, m.derived, m.estimates
    recs: list[Recommendation] = []
    eagain = sum(e.get("count", 0) for e in meas.send_errors if e.get("name") == "EAGAIN")
    other_errors = [e for e in meas.send_errors if e.get("name") != "EAGAIN"]

    # -- 1. Excessive generation rate ------------------------------------
    loss = meas.not_observed_before_drain_timeout
    if meas.send_failed > 0 or loss > 0 or meas.safety_stop or (
            der.delivery_ratio is not None and der.delivery_ratio < DELIVERY_OK):
        base = meas.receive_rate or (cfg.target_average_rate * (der.delivery_ratio or 0.5))
        suggested = max(1.0, math.floor(min(cfg.target_average_rate * 0.7, base * 0.8)))
        severe = (der.delivery_ratio is not None and der.delivery_ratio < 0.95) or eagain > 0 or meas.safety_stop
        recs.append(Recommendation(
            id="reduce_rate", category="rate", severity="high" if severe else "medium", confidence="high",
            title="Reduce the pulse generation rate",
            recommendation=f"Re-run at about {suggested:g} pulses/s (currently {cfg.target_average_rate:g} average) "
                           "and confirm that all sent pulses are delivered.",
            evidence=[
                Evidence(metric="send_failed", value=meas.send_failed, threshold=0),
                Evidence(metric="not_observed_before_drain_timeout", value=loss, threshold=0),
                Evidence(metric="delivery_ratio", value=_r(der.delivery_ratio), threshold=DELIVERY_OK, source="derived"),
                Evidence(metric="end_to_end_ratio", value=_r(der.end_to_end_ratio), source="derived"),
                Evidence(metric="receive_rate", value=_r(meas.receive_rate, 1)),
                Evidence(metric="safety_stop", value=meas.safety_stop),
            ],
            reasoning="Pulses were rejected, not delivered within the drain window, or the run hit a safety stop, so "
                      "this rate exceeded what the sender/receiver pair sustained in this environment. The suggestion "
                      "is 80% of the measured receive rate (capped at 70% of the target).",
            limitations="The sustainable rate depends on receiver work, priorities and other load on the guest and "
                        "host. A single run does not show run-to-run variability.",
            suggested_config={**cfg.model_dump(), "rate": suggested,
                              **({"ramp_start_rate": min(cfg.ramp_start_rate or suggested, suggested)}
                                 if cfg.pattern == "ramp" else {})},
        ))

    # -- 2. Receiver processing bottleneck --------------------------------
    util = est.receiver_utilization_estimate
    trend = der.latency_trend_ratio
    receiver_signals = []
    if util is not None and util >= UTIL_HIGH:
        receiver_signals.append(f"estimated utilisation {util:.2f}")
    if trend is not None and trend >= TREND_RATIO_HIGH:
        receiver_signals.append(f"latency grew {trend:.1f}x across the send window")
    if der.outstanding_trend == "growing":
        receiver_signals.append("observed outstanding pulses kept growing")
    if receiver_signals:
        recs.append(Recommendation(
            id="receiver_bottleneck", category="receiver",
            severity="high" if (util or 0) >= 1.0 or loss > 0 else "medium", confidence="medium",
            title="Investigate the receiver's processing time",
            recommendation="Reduce per-pulse work in the receiver, move heavy work off the receive path, or add "
                           "receiver threads, then re-run with the same rate to compare.",
            evidence=[
                Evidence(metric="receiver_utilization_estimate", value=util, threshold=UTIL_HIGH, source="estimate"),
                Evidence(metric="receiver_delay_us", value=cfg.receiver_delay_us, source="configuration"),
                Evidence(metric="latency_trend_ratio", value=_r(trend, 2), threshold=TREND_RATIO_HIGH, source="derived"),
                Evidence(metric="outstanding_trend", value=der.outstanding_trend, source="derived"),
                Evidence(metric="peak_outstanding_observed", value=meas.peak_outstanding_observed),
            ],
            reasoning="When arrivals outpace processing, pulses queue and each one waits behind the backlog: latency "
                      "rises over time and outstanding pulses accumulate. Signals: " + "; ".join(receiver_signals) + ".",
            limitations="Utilisation is estimated from the configured delay and ignores kernel and scheduling "
                        "overhead. Latency growth can also come from competing load on the guest or host.",
        ))

    # -- 3. Priority configuration ----------------------------------------
    tail = der.tail_ratio_p99_p50
    dl_ratio = der.deadline_violation_ratio
    if (tail is not None and tail >= TAIL_RATIO_HIGH) or (dl_ratio is not None and dl_ratio > DEADLINE_RATIO_OK):
        hint = ("The channel uses _NTO_CHF_FIXED_PRIORITY, so the receiver does not inherit pulse priority; its own "
                "thread priority decides when it runs." if cfg.fixed_priority else
                "Without _NTO_CHF_FIXED_PRIORITY the receiver inherits each pulse's priority when it receives it.")
        recs.append(Recommendation(
            id="review_priority", category="priority", severity="medium", confidence="low",
            title="Review pulse and thread priorities",
            recommendation=(f"Try a follow-up with pulse_priority above competing work (currently "
                            f"{cfg.pulse_priority}; values above {settings.max_pulse_priority} are not allowed by "
                            f"this backend) and/or an explicit receiver_thread_priority, changing one variable at a time."),
            evidence=[
                Evidence(metric="tail_ratio_p99_p50", value=_r(tail, 2), threshold=TAIL_RATIO_HIGH, source="derived"),
                Evidence(metric="latency_p99_us", value=meas.latency_us.p99),
                Evidence(metric="deadline_violation_ratio", value=_r(dl_ratio), threshold=DEADLINE_RATIO_OK,
                         source="derived"),
                Evidence(metric="pulse_priority", value=cfg.pulse_priority, source="configuration"),
                Evidence(metric="fixed_priority", value=cfg.fixed_priority, source="configuration"),
            ],
            reasoning="A large gap between median and tail latency, or frequent deadline misses, often means the "
                      "receiver sometimes waits for other threads to run first. " + hint,
            limitations="This is a hypothesis to test, not a diagnosis. Raising priorities can starve other work, "
                        "and under virtualisation the host scheduler may dominate the tail.",
        ))

    # -- 4. Queue resource exhaustion -------------------------------------
    # With a private pool, EAGAIN is that pool's own fixed limit (verified on QNX 8.0), handled in section 5;
    # this global-pool advice would be wrong there.
    if cfg.pool_size == 0 and (eagain > 0 or meas.safety_stop == "consecutive_eagain_limit"):
        recs.append(Recommendation(
            id="queue_resources", category="queue_resources", severity="high", confidence="high",
            title="Investigate pulse queue resource exhaustion (EAGAIN)",
            recommendation="Treat EAGAIN as a capacity limit: reduce the send rate or speed up the receiver. Consider "
                           "a private pulse pool (pool_size > 0) so this channel cannot draw on the kernel's global "
                           "pool, which other processes share.",
            evidence=[Evidence(metric="eagain_count", value=eagain, threshold=0),
                      Evidence(metric="eagain_rate", value=_r(der.eagain_rate), source="derived"),
                      Evidence(metric="peak_outstanding_observed", value=meas.peak_outstanding_observed),
                      Evidence(metric="safety_stop", value=meas.safety_stop)],
            reasoning="According to the QNX documentation, MsgSendPulse() fails with EAGAIN when the kernel has "
                      "insufficient resources to queue the pulse. Pulses were queued faster than they were consumed.",
            limitations="The point at which EAGAIN occurs depends on system-wide memory and other processes' pulse "
                        "usage; it is not a fixed per-channel limit.",
        ))
    if other_errors:
        recs.append(Recommendation(
            id="send_errors_other", category="measurement_quality", severity="high", confidence="high",
            title="Non-load send errors occurred",
            recommendation="Fix these errors before interpreting performance. They usually indicate a configuration or "
                           "permission problem, not load.",
            evidence=[Evidence(metric=f"send_error_{e.get('name')}", value=e.get("count")) for e in other_errors],
            reasoning="Errors such as EPERM, EINVAL or EBADF mean the pulse could not be sent for reasons unrelated "
                      "to queue capacity.",
            limitations="The engine stops sending on these errors, so the rest of the run is incomplete.",
        ))

    # -- 5. Private pulse pool --------------------------------------------
    peak = meas.peak_outstanding_observed
    if cfg.pool_size > 0:
        notif = meas.pool_exhaustion_notifications or 0
        if notif > 0 or loss > 0 or eagain > 0:
            target = max(cfg.pool_size + 1, math.ceil(peak * POOL_HEADROOM_FACTOR))
            recs.append(Recommendation(
                id="pool_capacity", category="pulse_pool", severity="medium", confidence="medium",
                title="Private pulse pool was exhausted",
                recommendation=f"If bursts are expected to be transient, try pool_size of about {target} "
                               f"(currently {cfg.pool_size}). If the overload is sustained, a larger pool only delays "
                               "exhaustion: reduce the rate or the receiver's work instead.",
                evidence=[Evidence(metric="eagain_count", value=eagain, threshold=0),
                          Evidence(metric="pool_exhaustion_notifications", value=notif, threshold=0),
                          Evidence(metric="not_observed_before_drain_timeout", value=loss, threshold=0),
                          Evidence(metric="peak_outstanding_observed", value=peak),
                          Evidence(metric="pool_size", value=cfg.pool_size, source="configuration")],
                reasoning="With _NTO_CHO_CUSTOM_EVENT the kernel notifies the owner instead of killing it when no "
                          "pulse is available, and the pulse is not queued: MsgSendPulse() fails with EAGAIN "
                          f"({eagain} times in this run). The suggested size is 1.5x the observed peak outstanding.",
                limitations="Count rejected pulses with eagain_count: notifications are rate-limited by rearm_threshold "
                            "(unless it exceeds pool_size), so they do not count them. "
                            "Peak outstanding is an application-level observation.",
                suggested_config={**cfg.model_dump(), "pool_size": min(target, 1_000_000), "pool_rearm": 0},
            ))
        elif peak < cfg.pool_size * 0.25:
            recs.append(Recommendation(
                id="pool_headroom", category="pulse_pool", severity="info", confidence="medium",
                title="Private pulse pool has unused headroom",
                recommendation=f"The observed peak ({peak}) used under 25% of the pool ({cfg.pool_size}). Keep the "
                               "margin if future bursts may be larger; reduce it only after testing those bursts.",
                evidence=[Evidence(metric="peak_outstanding_observed", value=peak),
                          Evidence(metric="pool_size", value=cfg.pool_size, source="configuration")],
                reasoning="The pool is allocated up front when the channel is created; unused pulses consume kernel "
                          "memory but provide burst tolerance.",
                limitations="Based on the bursts seen in this run only.",
            ))
    elif peak > 1000:
        recs.append(Recommendation(
            id="consider_pool", category="pulse_pool", severity="low", confidence="low",
            title="Consider a private pulse pool for isolation",
            recommendation="Pulses for this channel queued in the kernel's shared global pool. To isolate this channel "
                           "from other processes, try pool_size above the observed peak; the engine always sets an "
                           "explicit exhaustion event.",
            evidence=[Evidence(metric="peak_outstanding_observed", value=peak, threshold=1000)],
            reasoning="Per the QNX documentation, a private pool keeps unrelated processes from affecting this "
                      "channel's pulse allocation, and stops this channel from exhausting system-wide resources.",
            limitations="A private pool caps the backlog: when it is full, extra pulses are not queued.",
        ))

    # -- 6. Deadline ------------------------------------------------------
    if meas.deadline_violations > 0:
        recs.append(Recommendation(
            id="deadline", category="deadline",
            severity="high" if (dl_ratio or 0) > DEADLINE_RATIO_OK else "low", confidence="high",
            title="Deadline violations observed",
            recommendation=f"{meas.deadline_violations} delivered pulses exceeded the {meas.deadline_threshold_us:g} us "
                           "threshold. Check whether they cluster in particular intervals (Pulse Replay) before "
                           "changing the configuration.",
            evidence=[Evidence(metric="deadline_violations", value=meas.deadline_violations, threshold=0),
                      Evidence(metric="deadline_violation_ratio", value=_r(dl_ratio), threshold=DEADLINE_RATIO_OK,
                               source="derived"),
                      Evidence(metric="latency_p99_us", value=meas.latency_us.p99),
                      Evidence(metric="latency_max_us", value=meas.latency_us.max)],
            reasoning="Latency was measured per pulse on the guest's monotonic clock against your threshold.",
            limitations="Undelivered pulses are excluded from this count; see not_observed_before_drain_timeout.",
        ))

    # -- 7. Measurement quality -------------------------------------------
    lateness = meas.pacing_late_over_1ms or 0
    if meas.attempted and lateness / meas.attempted > LATE_FRACTION_HIGH:
        cp = (m.environment or {}).get("clock_period_ns")
        recs.append(Recommendation(
            id="pacing", category="measurement_quality", severity="low", confidence="high",
            title="Sender could not follow the intended schedule precisely",
            recommendation=("Use pacing='spin' for tighter send timing (it occupies a CPU while waiting), or treat "
                            "the achieved send rate as the actual load." if cfg.pacing == "sleep" else
                            "The sender itself was delayed; check for competing load, or lower the rate."),
            evidence=[Evidence(metric="late_over_1ms", value=lateness),
                      Evidence(metric="attempted", value=meas.attempted),
                      Evidence(metric="send_rate_vs_target", value=_r(der.send_rate_vs_target), source="derived"),
                      Evidence(metric="clock_period_ns", value=cp)],
            reasoning="Sleep-based pacing wakes on clock ticks, so pulses due between ticks are sent together as "
                      "micro-bursts.",
            limitations="Pacing lateness is measured against the deterministic schedule; it does not affect the "
                        "latency calculation itself.",
        ))
    if (m.environment or {}).get("num_cpus") == 1:
        recs.append(Recommendation(
            id="single_cpu", category="measurement_quality", severity="info", confidence="high",
            title="Single-CPU guest",
            recommendation="Sender and receiver share one CPU, so they compete directly. Consider a multi-CPU VM "
                           "(QEMU -smp) for a separate comparison.",
            evidence=[Evidence(metric="num_cpus", value=1)],
            reasoning="Contention on one CPU makes latency depend on scheduling decisions between the two threads.",
            limitations="Multi-CPU results under QEMU still reflect the host's scheduling of virtual CPUs.",
        ))

    # -- 8. Operating range and follow-up ---------------------------------
    rng = None
    if record.data_source == DataSource.qnx_native_engine:  # never derive a range from synthetic data
        rng = operating_range(record, m, history or [])
    ok, reasons = passes_criteria(m)
    rate = cfg.target_average_rate
    if ok:
        nxt = (rng.lowest_failing_rate + rate) / 2 if rng and rng.lowest_failing_rate else rate * 2
        why = ("Midway between this passing rate and the lowest failing rate (bisection)."
               if rng and rng.lowest_failing_rate else "No failing rate is known yet; double the rate to find the limit.")
    else:
        lower = rng.highest_passing_rate if rng and rng.highest_passing_rate else rate / 2
        nxt = (lower + rate) / 2
        why = "Midway between the highest known passing rate (or half this rate) and this failing rate (bisection)."
    nxt = max(1.0, min(round(nxt), settings.max_rate))
    follow_cfg = cfg.model_dump()
    if cfg.pattern == "ramp" and cfg.ramp_start_rate:
        scale = nxt / rate
        follow_cfg.update(rate=round(cfg.rate * scale), ramp_start_rate=max(1, round(cfg.ramp_start_rate * scale)))
    else:
        follow_cfg["rate"] = nxt
    exp_pulses = nxt * cfg.duration_ms / 1000.0
    if exp_pulses > follow_cfg["max_pulses"]:
        follow_cfg["max_pulses"] = min(settings.max_total_pulses, int(exp_pulses * 1.1) + 1)
    recs.append(Recommendation(
        id="follow_up", category="follow_up", severity="info", confidence="medium",
        title="Recommended follow-up experiment",
        recommendation=f"Run the same configuration at about {nxt:g} pulses/s average, and repeat each point at least "
                       "3 times to see run-to-run variability.",
        evidence=[Evidence(metric="passes_criteria", value=ok, source="derived"),
                  Evidence(metric="failed_criteria", value=reasons or None, source="derived")],
        reasoning=why,
        limitations="Changes only the rate; vary other parameters separately so that effects can be attributed.",
        suggested_config=follow_cfg,
    ))
    if rng is not None:
        recs.append(Recommendation(
            id="operating_range", category="operating_range", severity="info", confidence="medium",
            title="Tested operating range in this environment",
            recommendation=rng.statement,
            evidence=[Evidence(metric="comparable_experiments", value=rng.comparable_experiments, source="history"),
                      Evidence(metric="highest_passing_rate", value=rng.highest_passing_rate, source="history"),
                      Evidence(metric="lowest_failing_rate", value=rng.lowest_failing_rate, source="history")],
            reasoning="Aggregates completed runs that share the environment fingerprint and key configuration fields.",
            limitations="Only rates that were actually tested are covered; behaviour between and beyond them is "
                        "unknown. Results do not carry over to other hardware or OS configurations.",
        ))

    return AdvisorReport(experiment_id=record.id, data_source=record.data_source, generated_at=utcnow(),
                         advisor_version=ADVISOR_VERSION, recommendations=recs, operating_range=rng,
                         disclaimer=DISCLAIMER)
