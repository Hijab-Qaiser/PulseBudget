// Non-overlapping partition of attempted pulses, following the engine's
// accounting (native/src/engine.cpp, analysis):
//   attempted = send_failed + sent_ok
//   sent_ok   = received (matched) + not_observed_before_drain_timeout
//   received  = within deadline + deadline_violations
// so the four categories below sum exactly to `attempted`.

import type { MeasuredMetrics } from '../api/types';

export type OutcomeKey = 'within' | 'late' | 'unseen' | 'failed';

export interface OutcomeSlice {
  key: OutcomeKey;
  label: string;
  description: string;
  count: number;
  color: string;
}

export interface OutcomeBreakdown {
  slices: OutcomeSlice[];
  denominator: number;
  /** attempted - sum(slices); 0 when the document is internally consistent. */
  unaccounted: number;
}

export const OUTCOME_COLORS: Record<OutcomeKey, string> = {
  within: 'var(--color-outcome-ok)',
  late: 'var(--color-outcome-late)',
  unseen: 'var(--color-outcome-unseen)',
  failed: 'var(--color-outcome-failed)',
};

export function outcomeBreakdown(m: Pick<MeasuredMetrics,
  'attempted' | 'send_failed' | 'received' | 'not_observed_before_drain_timeout' | 'deadline_violations'>): OutcomeBreakdown {
  const late = Math.min(m.deadline_violations, m.received);
  const slices: OutcomeSlice[] = [
    { key: 'within', label: 'Received within deadline', description: 'Observed by the receiver with latency ≤ the deadline threshold.', count: m.received - late, color: OUTCOME_COLORS.within },
    { key: 'late', label: 'Received after deadline', description: 'Observed, but latency exceeded the deadline threshold.', count: late, color: OUTCOME_COLORS.late },
    { key: 'unseen', label: 'Not observed before drain timeout', description: 'Sent successfully but not received before the drain timeout ended.', count: m.not_observed_before_drain_timeout, color: OUTCOME_COLORS.unseen },
    { key: 'failed', label: 'Send failed', description: 'MsgSendPulse() returned an error (for example EAGAIN).', count: m.send_failed, color: OUTCOME_COLORS.failed },
  ];
  const sum = slices.reduce((a, s) => a + s.count, 0);
  return { slices, denominator: m.attempted, unaccounted: m.attempted - sum };
}
