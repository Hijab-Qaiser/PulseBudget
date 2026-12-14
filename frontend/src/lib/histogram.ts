// Latency histogram from the engine's buckets (`histogram.upper_bounds_ns`,
// `histogram.counts`; the last upper bound may be null = open-ended).
// Nothing is interpolated: each bar is one engine bucket.
import type { MetricsResponse } from '../api/types';

export interface Bucket {
  index: number;
  loNs: number;
  hiNs: number | null;
  count: number;
  label: string;
  /** Every pulse in the bucket exceeded the deadline (lower bound ≥ deadline). */
  aboveDeadline: boolean;
  /** The deadline falls inside this bucket. */
  containsDeadline: boolean;
}

export function fmtNs(ns: number): string {
  if (ns < 1000) return `${ns} ns`;
  if (ns < 1_000_000) return `${+(ns / 1000).toPrecision(3)} µs`;
  if (ns < 1_000_000_000) return `${+(ns / 1_000_000).toPrecision(3)} ms`;
  return `${+(ns / 1_000_000_000).toPrecision(3)} s`;
}

/** Compact axis label: "16–32 µs", "≥ 2.1 s". */
export function rangeLabel(lo: number, hi: number | null): string {
  if (hi === null) return `≥ ${fmtNs(lo)}`;
  const [a, ua] = fmtNs(lo).split(' ');
  const [b, ub] = fmtNs(hi).split(' ');
  return lo === 0 ? `< ${fmtNs(hi)}` : ua === ub ? `${a}–${b} ${ub}` : `${fmtNs(lo)}–${fmtNs(hi)}`;
}

export function buildBuckets(h: MetricsResponse['histogram'], deadlineUs: number | null): Bucket[] {
  const bounds = h.upper_bounds_ns ?? [];
  const counts = h.counts ?? [];
  if (!bounds.length || bounds.length !== counts.length) return [];
  const deadlineNs = deadlineUs != null ? deadlineUs * 1000 : null;
  const all: Bucket[] = bounds.map((hi, i) => {
    const lo = i === 0 ? 0 : (bounds[i - 1] ?? 0);
    return {
      index: i,
      loNs: lo,
      hiNs: hi,
      count: counts[i] ?? 0,
      label: rangeLabel(lo, hi),
      aboveDeadline: deadlineNs != null && lo >= deadlineNs,
      containsDeadline: deadlineNs != null && lo < deadlineNs && (hi === null || deadlineNs <= hi),
    };
  });
  // Trim empty buckets at both ends, keeping one empty neighbour for context
  // and always keeping the bucket that contains the deadline.
  const nonEmpty = all.map((b, i) => (b.count > 0 || b.containsDeadline ? i : -1)).filter((i) => i >= 0);
  if (!nonEmpty.length) return [];
  const first = Math.max(0, nonEmpty[0] - 1);
  const last = Math.min(all.length - 1, nonEmpty[nonEmpty.length - 1] + 1);
  return all.slice(first, last + 1);
}

/** Bucket label containing a latency value (µs), for percentile markers. */
export function bucketLabelFor(buckets: Bucket[], valueUs: number | null | undefined): string | null {
  if (valueUs == null || !Number.isFinite(valueUs)) return null;
  const ns = valueUs * 1000;
  const b = buckets.find((x) => ns > x.loNs && (x.hiNs === null || ns <= x.hiNs)) ?? (ns <= (buckets[0]?.loNs ?? 0) ? buckets[0] : undefined);
  return b?.label ?? null;
}
