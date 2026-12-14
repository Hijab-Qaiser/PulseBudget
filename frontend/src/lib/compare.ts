import type { MetricDelta, Verdict } from '../api/types';
import { fmtInt, fmtPct, fmtRate, fmtUs } from './format';

/** Display metadata for the metrics POST /api/compare returns. */
export const METRIC_META: Record<string, { label: string; format: (v: number | null) => string; group: 'latency' | 'throughput' | 'delivery' | 'deadline' | 'load' }> = {
  latency_p50_us: { label: 'P50 latency', format: fmtUs, group: 'latency' },
  latency_p95_us: { label: 'P95 latency', format: fmtUs, group: 'latency' },
  latency_p99_us: { label: 'P99 latency', format: fmtUs, group: 'latency' },
  latency_max_us: { label: 'Max latency', format: fmtUs, group: 'latency' },
  send_rate: { label: 'Send rate · active window', format: fmtRate, group: 'throughput' },
  overall_send_rate: { label: 'Send rate · configured window', format: fmtRate, group: 'throughput' },
  receive_rate: { label: 'Receive rate', format: fmtRate, group: 'throughput' },
  delivery_ratio: { label: 'Delivered · of accepted', format: (v) => fmtPct(v, 2), group: 'delivery' },
  end_to_end_ratio: { label: 'End-to-end · of attempted', format: (v) => fmtPct(v, 2), group: 'delivery' },
  send_failure_rate: { label: 'Send failure rate', format: (v) => fmtPct(v, 2), group: 'delivery' },
  not_observed_before_drain_timeout: { label: 'Not observed', format: fmtInt, group: 'delivery' },
  deadline_violations: { label: 'Deadline violations', format: fmtInt, group: 'deadline' },
  deadline_violation_ratio: { label: 'Deadline miss rate', format: (v) => fmtPct(v, 2), group: 'deadline' },
  peak_outstanding_observed: { label: 'Peak outstanding', format: fmtInt, group: 'load' },
};

export const metricLabel = (key: string) => METRIC_META[key]?.label ?? key;
export const metricFormat = (key: string, v: number | null) => (METRIC_META[key] ? METRIC_META[key].format(v) : v === null ? '—' : String(v));

export const VERDICT: Record<Verdict, { label: string; cls: string; dot: string }> = {
  improvement: { label: 'Better', cls: 'bg-mint-50 text-mint-700 ring-mint/25', dot: 'bg-mint' },
  regression: { label: 'Worse', cls: 'bg-rose-50 text-rose-700 ring-rose/25', dot: 'bg-rose' },
  unchanged: { label: 'Within tolerance', cls: 'bg-plum/[0.04] text-muted ring-plum/10', dot: 'bg-subtle' },
  not_comparable: { label: 'Not comparable', cls: 'bg-gold-50 text-gold-800 ring-gold/30', dot: 'bg-gold' },
};

/** Signed percent text for a delta, or null when the backend gives none. */
export function deltaText(d: MetricDelta): string | null {
  if (d.percent_change === null || d.percent_change === undefined) return null;
  const v = d.percent_change;
  const sign = v > 0 ? '+' : v < 0 ? '−' : '±';
  return `${sign}${Math.abs(v) >= 100 ? Math.abs(v).toFixed(0) : Math.abs(v).toFixed(1)}%`;
}

export function fmtConfigValue(v: unknown): string {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  if (typeof v === 'number') return v.toLocaleString('en-US');
  return String(v);
}
