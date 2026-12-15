// The pulse budget: the highest pulse rate at which this guest still delivered
// every pulse inside its deadline. Found by a sweep of real runs at rising
// rates, stopping at the first rate that fails.

import type { ExperimentRecord } from '../api/types';
import { fmtInt, fmtPct, fmtUs } from './format';

export const SWEEP_RATES = [1000, 2000, 5000, 10000, 20000, 50000, 100000];
export const SWEEP_NAME = 'Budget sweep';
/** Sweep runs carry this in `description`, followed by the sweep's id. */
export const SWEEP_TAG = 'pulse-budget-sweep:';

export interface Verdict {
  pass: boolean;
  /** Why it failed, in words; empty when it passed. */
  reason: string;
}

/** A rate passes when the run completed, every accepted pulse arrived, none were rejected and P99 met the deadline. */
export function judge(r: ExperimentRecord): Verdict {
  const s = r.summary;
  if (r.status === 'safety_stopped') return { pass: false, reason: 'the engine stopped the run' };
  if (r.status !== 'completed' || !s) return { pass: false, reason: `run ${r.status.replace('_', ' ')}` };
  if ((s.send_failed ?? 0) > 0) return { pass: false, reason: `${fmtInt(s.send_failed)} sends rejected` };
  if (s.delivery_ratio !== null && s.delivery_ratio !== undefined && s.delivery_ratio < 0.9999) return { pass: false, reason: `delivered ${fmtPct(s.delivery_ratio, 2)}` };
  const p99 = s.latency_p99_us;
  if (p99 === null || p99 === undefined) return { pass: false, reason: 'no latency measured' };
  if (p99 > r.config.deadline_us) return { pass: false, reason: `P99 ${fmtUs(p99)} over the ${fmtUs(r.config.deadline_us)} deadline` };
  return { pass: true, reason: '' };
}

export interface Budget {
  /** Highest passing rate; null when even the lowest rate failed. */
  rate: number | null;
  /** The rate that failed, or null when every rate in the sweep passed. */
  failedAt: number | null;
  failedBecause: string;
  deadline_us: number;
  measuredAt: string;
  runs: ExperimentRecord[];
}

/** The result of the most recent finished sweep among `records`, or null if there is none. */
export function latestBudget(records: ExperimentRecord[]): Budget | null {
  const sweeps = new Map<string, ExperimentRecord[]>();
  for (const r of records) {
    if (!r.description?.startsWith(SWEEP_TAG)) continue;
    const list = sweeps.get(r.description) ?? [];
    list.push(r);
    sweeps.set(r.description, list);
  }
  let best: ExperimentRecord[] | null = null;
  for (const runs of sweeps.values()) {
    if (runs.some((r) => r.status === 'queued' || r.status === 'running')) continue;
    const at = Math.max(...runs.map((r) => Date.parse(r.created_at)));
    if (!best || at > Math.max(...best.map((r) => Date.parse(r.created_at)))) best = runs;
  }
  if (!best) return null;
  const runs = [...best].sort((a, b) => a.config.rate - b.config.rate);
  let rate: number | null = null;
  let failedAt: number | null = null;
  let failedBecause = '';
  for (const r of runs) {
    const v = judge(r);
    if (v.pass) rate = r.config.rate;
    else { failedAt = r.config.rate; failedBecause = v.reason; break; }
  }
  return { rate, failedAt, failedBecause, deadline_us: runs[0].config.deadline_us, measuredAt: runs[runs.length - 1].created_at, runs };
}
