// Client-side mirror of backend ExperimentConfig validation
// (backend/app/models/experiment.py). The backend remains the source of truth:
// it re-validates every request and may enforce stricter deployment limits.

import type { ExperimentConfig, Pattern } from '../api/types';

export const DEFAULT_CONFIG: ExperimentConfig = {
  pattern: 'constant',
  rate: 1000,
  ramp_start_rate: null,
  duration_ms: 2000,
  burst_size: 50,
  pulse_priority: 10,
  receiver_delay_us: 0,
  deadline_us: 1000,
  drain_timeout_ms: 1000,
  receive_timeout_ms: 50,
  interval_ms: 100,
  max_pulses: 1_000_000,
  max_outstanding: 50000,
  eagain_abort: 1000,
  pool_size: 0,
  pool_rearm: 0,
  fixed_priority: false,
  sender_thread_priority: 0,
  receiver_thread_priority: 0,
  sample_limit: 2000,
  pacing: 'sleep',
};

type NumericKey = {
  [K in keyof ExperimentConfig]: ExperimentConfig[K] extends number | null ? K : never;
}[keyof ExperimentConfig];

export interface FieldSpec {
  key: NumericKey;
  label: string;
  unit: string;
  /** Model bounds (hard, from the Pydantic model). */
  min: number;
  max: number;
  /** Default backend deployment limit (PB_MAX_*), if any. Server may differ. */
  softMax?: number;
  softMaxEnv?: string;
  integer: boolean;
  log?: boolean;
  help: string;
}

export const FIELD_SPECS: Record<NumericKey, FieldSpec> = {
  rate: {
    key: 'rate', label: 'Pulse rate', unit: 'pulses/s', min: 1, max: 200000, softMax: 100000, softMaxEnv: 'PB_MAX_RATE',
    integer: false, log: true,
    help: 'Average send rate for constant and burst patterns; the end rate for a ramp.',
  },
  ramp_start_rate: {
    key: 'ramp_start_rate', label: 'Ramp start rate', unit: 'pulses/s', min: 1, max: 200000, softMax: 100000,
    softMaxEnv: 'PB_MAX_RATE', integer: false, log: true, help: 'Rate at the start of the send window (ramp only).',
  },
  duration_ms: {
    key: 'duration_ms', label: 'Duration', unit: 'ms', min: 100, max: 120000, softMax: 60000,
    softMaxEnv: 'PB_MAX_DURATION_MS', integer: true, log: true, help: 'Length of the send window.',
  },
  burst_size: {
    key: 'burst_size', label: 'Burst size', unit: 'pulses', min: 1, max: 10000, integer: true, log: true,
    help: 'Pulses sent back-to-back per burst; bursts are spaced so the long-run average equals the rate.',
  },
  pulse_priority: {
    key: 'pulse_priority', label: 'Pulse priority', unit: '', min: 1, max: 255, softMax: 63,
    softMaxEnv: 'PB_MAX_PULSE_PRIORITY', integer: true, help: 'Priority passed to MsgSendPulse().',
  },
  receiver_delay_us: {
    key: 'receiver_delay_us', label: 'Receiver processing delay', unit: 'µs', min: 0, max: 100000, integer: true,
    log: true, help: 'Simulated per-pulse work in the receiver thread (busy-wait).',
  },
  deadline_us: {
    key: 'deadline_us', label: 'Deadline threshold', unit: 'µs', min: 1, max: 10_000_000, integer: true, log: true,
    help: 'Send-to-receive latency above this counts as a deadline violation.',
  },
  drain_timeout_ms: {
    key: 'drain_timeout_ms', label: 'Drain timeout', unit: 'ms', min: 0, max: 30000, integer: true,
    help: 'Time allowed after sending ends for outstanding pulses to arrive.',
  },
  receive_timeout_ms: {
    key: 'receive_timeout_ms', label: 'Receive timeout', unit: 'ms', min: 1, max: 1000, integer: true,
    help: 'Bound for each MsgReceivePulse() call (TimerTimeout).',
  },
  interval_ms: {
    key: 'interval_ms', label: 'Activity interval', unit: 'ms', min: 10, max: 10000, integer: true,
    help: 'Width of the per-interval activity buckets in the result.',
  },
  max_pulses: {
    key: 'max_pulses', label: 'Pulse cap', unit: 'pulses', min: 1, max: 5_000_000, softMax: 2_000_000,
    softMaxEnv: 'PB_MAX_TOTAL_PULSES', integer: true, help: 'Hard cap on attempted pulses; must cover rate × duration.',
  },
  max_outstanding: {
    key: 'max_outstanding', label: 'Outstanding safety stop', unit: 'pulses', min: 1, max: 1_000_000, integer: true,
    help: 'Stops the run if the observed outstanding count exceeds this.',
  },
  eagain_abort: {
    key: 'eagain_abort', label: 'EAGAIN safety stop', unit: 'failures', min: 1, max: 1_000_000, integer: true,
    help: 'Stops after this many consecutive EAGAIN send failures.',
  },
  pool_size: {
    key: 'pool_size', label: 'Private pool size', unit: 'pulses', min: 0, max: 1_000_000, integer: true, log: true,
    help: '0 uses the kernel global pool. > 0 creates a private pulse pool with an explicit exhaustion notification (never the default SIGKILL policy).',
  },
  pool_rearm: {
    key: 'pool_rearm', label: 'Pool rearm threshold', unit: 'pulses', min: 0, max: 1_000_001, integer: true,
    help: 'Private pool notification rearm threshold; 0 = automatic. Must be ≤ pool size + 1.',
  },
  sender_thread_priority: {
    key: 'sender_thread_priority', label: 'Sender thread priority', unit: '', min: 0, max: 255, softMax: 63,
    softMaxEnv: 'PB_MAX_THREAD_PRIORITY', integer: true, help: '0 inherits the engine priority.',
  },
  receiver_thread_priority: {
    key: 'receiver_thread_priority', label: 'Receiver thread priority', unit: '', min: 0, max: 255, softMax: 63,
    softMaxEnv: 'PB_MAX_THREAD_PRIORITY', integer: true, help: '0 inherits the engine priority.',
  },
  sample_limit: {
    key: 'sample_limit', label: 'Trace samples', unit: 'samples', min: 0, max: 20000, integer: true,
    help: 'Per-pulse samples kept for replay.',
  },
};

export function targetAverageRate(c: ExperimentConfig): number {
  return c.pattern === 'ramp' ? ((c.ramp_start_rate ?? 0) + c.rate) / 2 : c.rate;
}

export function expectedPulses(c: ExperimentConfig): number {
  return (targetAverageRate(c) * c.duration_ms) / 1000;
}

export interface ValidationResult {
  errors: Partial<Record<keyof ExperimentConfig | 'config', string>>;
  warnings: Partial<Record<keyof ExperimentConfig | 'config', string>>;
  valid: boolean;
}

function checkNumber(spec: FieldSpec, v: number | null): string | undefined {
  if (v === null || v === undefined || Number.isNaN(v)) return 'A value is required.';
  if (spec.integer && !Number.isInteger(v)) return 'Must be a whole number.';
  if (v < spec.min || v > spec.max) return `Must be between ${spec.min.toLocaleString('en-US')} and ${spec.max.toLocaleString('en-US')}.`;
  return undefined;
}

/** Fields that only apply to one pattern are not validated for the others. */
const PATTERN_ONLY: Partial<Record<NumericKey, Pattern>> = { ramp_start_rate: 'ramp', burst_size: 'burst' };

export function validateConfig(c: ExperimentConfig): ValidationResult {
  const errors: ValidationResult['errors'] = {};
  const warnings: ValidationResult['warnings'] = {};

  for (const spec of Object.values(FIELD_SPECS)) {
    const only = PATTERN_ONLY[spec.key];
    if (only && c.pattern !== only) continue;
    const v = c[spec.key] as number | null;
    const err = checkNumber(spec, v);
    if (err) errors[spec.key] = err;
    else if (spec.softMax !== undefined && v !== null && v > spec.softMax) {
      warnings[spec.key] = `Above the default backend limit (${spec.softMax.toLocaleString('en-US')}, ${spec.softMaxEnv}); the server may reject it.`;
    }
  }

  if (c.pool_size === 0 && c.pool_rearm !== 0) errors.pool_rearm = 'Rearm threshold requires a private pool (pool size > 0).';
  if (c.pool_size > 0 && c.pool_rearm > c.pool_size + 1) errors.pool_rearm = 'Must be ≤ pool size + 1.';

  if (!errors.rate && !errors.duration_ms && !errors.ramp_start_rate) {
    const n = expectedPulses(c);
    if (n < 1) errors.config = 'Rate × duration yields fewer than one pulse.';
    else if (!errors.max_pulses && n > c.max_pulses) {
      errors.max_pulses = `Rate × duration (~${Math.floor(n).toLocaleString('en-US')} pulses) exceeds the pulse cap.`;
    }
  }

  return { errors, warnings, valid: Object.keys(errors).length === 0 };
}

/** Builds the config object sent to POST /api/tests (only model fields). */
export function toRequestConfig(c: ExperimentConfig): ExperimentConfig {
  const burstOk = Number.isInteger(c.burst_size) && c.burst_size >= 1 && c.burst_size <= 10000;
  return {
    ...c,
    ramp_start_rate: c.pattern === 'ramp' ? c.ramp_start_rate : null,
    // burst_size is ignored unless pattern is burst; never let a stale value block the request.
    burst_size: c.pattern === 'burst' || burstOk ? c.burst_size : DEFAULT_CONFIG.burst_size,
  };
}

export function configsEqual(a: ExperimentConfig, b: ExperimentConfig): boolean {
  return (Object.keys(DEFAULT_CONFIG) as (keyof ExperimentConfig)[]).every((k) => a[k] === b[k]);
}
