# Smart Advisor rules (v1.0.0)

The advisor is deterministic and runs locally; no AI service is involved. It takes one experiment's metrics, plus
the history of completed experiments, and emits recommendations. Each one carries `evidence` (metric, value,
threshold, source), `reasoning` and `limitations`. It never states that a configuration is safe, guaranteed or
production-ready.

| Constant | Value | Meaning |
|---|---|---|
| `DELIVERY_OK` | 0.999 | minimum delivery ratio for a "passing" run |
| `DEADLINE_RATIO_OK` | 0.01 | maximum fraction of delivered pulses over the deadline |
| `TAIL_RATIO_HIGH` | 10 | p99/p50 latency ratio treated as a heavy tail |
| `TREND_RATIO_HIGH` | 3 | latency growth (last third vs first third of the send window) |
| `UTIL_HIGH` | 0.8 | estimated receiver utilisation (rate × configured delay) |
| `LATE_FRACTION_HIGH` | 0.05 | fraction of sends more than 1 ms behind schedule |
| `POOL_HEADROOM_FACTOR` | 1.5 | suggested pool size relative to observed peak outstanding |

| Rule id | Triggers when | Suggests |
|---|---|---|
| `reduce_rate` | any failed send, undelivered pulses, a safety stop, or delivery < 0.999 | a rate of min(70 % of target, 80 % of measured receive rate), with `suggested_config` |
| `receiver_bottleneck` | utilisation estimate ≥ 0.8, latency trend ≥ 3×, or growing outstanding | reducing or offloading receiver work, or adding receivers |
| `review_priority` | p99/p50 ≥ 10 or deadline violation ratio > 1 % | testing a higher pulse or receiver priority, one change at a time (low confidence: a hypothesis) |
| `queue_resources` | global pool (`pool_size = 0`) and any `EAGAIN`, or a stop after consecutive `EAGAIN` | treating it as a capacity limit; a private pool for isolation |
| `send_errors_other` | errors other than `EAGAIN` | fixing the configuration or permission problem first |
| `pool_capacity` | pool enabled and (`EAGAIN` send failures, exhaustion notifications > 0 or undelivered pulses) | pool ≈ 1.5 × peak outstanding for transient bursts; otherwise reduce load |
| `pool_headroom` | pool enabled, peak outstanding < 25 % of the pool | keeping the margin unless larger bursts have been tested |
| `consider_pool` | global pool and peak outstanding > 1000 | a private pool for isolation |
| `deadline` | any deadline violation | inspecting where violations cluster (Replay) |
| `pacing` | > 5 % of sends late by > 1 ms | `pacing: spin`, or using the achieved rate as the actual load |
| `single_cpu` | guest reports 1 CPU | a multi-CPU comparison |
| `follow_up` | always | bisection: midway between the highest passing and lowest failing rate; doubles the rate if nothing has failed yet |
| `operating_range` | QNX data only | the tested range among comparable runs |

**Comparable runs** (for the operating range and bisection) share all of the following:
* the same environment fingerprint (`sysname`, `release`, `machine`, `num_cpus`) and `data_source`;
* the same `pattern`, `burst_size` (for burst runs), `receiver_delay_us`, `pulse_priority`, `pool_size`,
  `fixed_priority`, `deadline_us` and `pacing`.

**Passing** means:
* status `completed`, no failed sends, and no safety stop or pulse cap (a `safety_stopped` run counts as a
  failing run at its rate, so it can bound the range);
* delivery ratio ≥ 0.999;
* deadline violation ratio ≤ 1 %.

Synthetic data never produces an operating range.
