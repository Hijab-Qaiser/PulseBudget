// Shared rules for interpreting experiment records. One place decides what
// counts as a complete measurement so every screen agrees.
import type { DataSource, ExperimentRecord, ExperimentStatus } from '../api/types';

/** A result that does not cover the full planned run (cancelled, safety-stopped, or failed after producing a result). */
export function isPartial(status: ExperimentStatus, hasResult: boolean): boolean {
  return hasResult && (status === 'cancelled' || status === 'failed' || status === 'safety_stopped');
}

export const isPartialRecord = (r: ExperimentRecord) => isPartial(r.status, r.has_result);

/** Completed runs with a result summary: the only runs aggregated into KPIs. */
export const isCompleteMeasurement = (r: ExperimentRecord) => r.status === 'completed' && r.has_result && !!r.summary;

export const SOURCE_LABEL: Record<DataSource, string> = { qnx_native_engine: 'Real QNX', synthetic: 'Synthetic preview' };

export const STATUS_LABEL: Record<ExperimentStatus, string> = {
  queued: 'Queued',
  running: 'Running',
  completed: 'Completed',
  safety_stopped: 'Safety stop',
  cancelled: 'Cancelled',
  failed: 'Failed',
};

/** Planned send-window length of a run, from its configuration. */
export const plannedDurationMs = (r: ExperimentRecord) => r.config.duration_ms;

/** Wall-clock time from start to finish, when both are recorded. */
export function wallClockMs(r: ExperimentRecord): number | null {
  if (!r.started_at || !r.finished_at) return null;
  const ms = new Date(r.finished_at).getTime() - new Date(r.started_at).getTime();
  return Number.isFinite(ms) && ms >= 0 ? ms : null;
}

/** Plain-language names for the engine's stop reasons (`counts.safety_stop`, or the pulse cap). */
const STOP_REASON_LABEL: Record<string, string> = {
  max_outstanding_limit: 'outstanding-pulse limit reached (max_outstanding)',
  consecutive_eagain_limit: 'too many consecutive EAGAIN send failures (eagain_abort)',
  receiver_exited: 'receiver thread exited',
  pulse_cap_reached: 'per-run pulse cap reached (max_pulses)',
};

export const stopReasonText = (reason: string | null | undefined): string | null =>
  reason ? STOP_REASON_LABEL[reason] ?? reason : null;

/**
 * End-to-end success among attempted pulses (received ÷ attempted). Uses the
 * backend's value; falls back to the same arithmetic on the record's own counts.
 * Contrast with `delivery_ratio` = received ÷ sent OK (accepted pulses only).
 */
export function endToEndRatio(s: { end_to_end_ratio?: number | null; received: number | null; attempted: number | null } | null | undefined): number | null {
  if (!s) return null;
  if (s.end_to_end_ratio != null) return s.end_to_end_ratio;
  return s.received != null && s.attempted ? s.received / s.attempted : null;
}

/** One wording for the throughput and delivery definitions on every screen (matches docs/API.md). */
export const METRIC_HELP = {
  targetRate: 'Configured target average rate (pulses/s). For a ramp, the mean of start and end rate.',
  activeRate: 'Engine send rate: sent OK ÷ active send window, from the start to the sender’s last send. With few bursts the active window is shorter than the configured duration, so this can exceed the target.',
  overallRate: 'Overall send rate: sent OK ÷ configured send window (duration). Not defined when the run ended early.',
  delivered: 'Delivered among accepted pulses: received ÷ sent OK. Sends the kernel rejected (for example EAGAIN) are not in this ratio.',
  endToEnd: 'End-to-end success among attempted pulses: received ÷ attempted. Rejected sends and pulses not observed before the drain timeout count as unsuccessful.',
} as const;
