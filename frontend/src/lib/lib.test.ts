import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, expectedPulses, toRequestConfig, validateConfig } from './experimentConfig';
import { outcomeBreakdown } from './outcomes';
import { buildPatternPreview } from './patternPreview';
import { DASH, fmtInt, fmtUs, safeRatio } from './format';
import { eventToLog } from './logs';
import type { ExperimentConfig } from '../api/types';

const cfg = (over: Partial<ExperimentConfig> = {}): ExperimentConfig => ({ ...DEFAULT_CONFIG, ...over });

describe('experiment form validation (mirrors backend ExperimentConfig)', () => {
  it('accepts the backend defaults', () => {
    expect(validateConfig(cfg()).valid).toBe(true);
  });

  it('enforces model bounds and integers', () => {
    const r = validateConfig(cfg({ rate: 0, duration_ms: 99.5, pulse_priority: 256 }));
    expect(r.valid).toBe(false);
    expect(r.errors.rate).toMatch(/between 1 and 200,000/);
    expect(r.errors.duration_ms).toBe('Must be a whole number.');
    expect(r.errors.pulse_priority).toMatch(/between 1 and 255/);
  });

  it('requires a ramp start rate only for ramps', () => {
    expect(validateConfig(cfg({ pattern: 'ramp', ramp_start_rate: null })).errors.ramp_start_rate).toBe('A value is required.');
    expect(validateConfig(cfg({ pattern: 'constant', ramp_start_rate: null })).valid).toBe(true);
  });

  it('checks the pulse pool rearm rules', () => {
    expect(validateConfig(cfg({ pool_size: 0, pool_rearm: 5 })).errors.pool_rearm).toMatch(/requires a private pool/);
    expect(validateConfig(cfg({ pool_size: 10, pool_rearm: 12 })).errors.pool_rearm).toMatch(/≤ pool size \+ 1/);
    expect(validateConfig(cfg({ pool_size: 10, pool_rearm: 11 })).valid).toBe(true);
  });

  it('rejects workloads above the pulse cap and warns above default backend limits', () => {
    const r = validateConfig(cfg({ rate: 150000, duration_ms: 10000 }));
    expect(r.errors.max_pulses).toMatch(/exceeds the pulse cap/);
    expect(r.warnings.rate).toMatch(/PB_MAX_RATE/);
    expect(expectedPulses(cfg({ pattern: 'ramp', ramp_start_rate: 1000, rate: 3000, duration_ms: 1000 }))).toBe(2000);
  });

  it('never sends stale pattern-only fields', () => {
    const out = toRequestConfig(cfg({ pattern: 'constant', ramp_start_rate: 500, burst_size: 0 }));
    expect(out.ramp_start_rate).toBeNull();
    expect(out.burst_size).toBe(DEFAULT_CONFIG.burst_size);
  });
});

describe('pulse outcome breakdown', () => {
  it('partitions attempted pulses without overlap', () => {
    const b = outcomeBreakdown({ attempted: 2000, send_failed: 179, received: 821, not_observed_before_drain_timeout: 1000, deadline_violations: 21 });
    expect(b.slices.map((s) => s.count)).toEqual([800, 21, 1000, 179]);
    expect(b.slices.reduce((a, s) => a + s.count, 0)).toBe(b.denominator);
    expect(b.unaccounted).toBe(0);
  });
});

describe('pattern preview (configuration arithmetic, not measurement)', () => {
  it('is flat for constant patterns', () => {
    const p = buildPatternPreview(cfg({ rate: 4800, duration_ms: 1000 }), 48)!;
    expect(new Set(p.points.map((x) => x.pulses))).toEqual(new Set([100]));
    expect(p.points.reduce((a, x) => a + x.pulses, 0)).toBe(4800);
  });

  it('shows spikes for bursts and zooms long windows', () => {
    const p = buildPatternPreview(cfg({ pattern: 'burst', rate: 4000, burst_size: 40, duration_ms: 5000 }), 48)!;
    expect(p.zoomed).toBe(true);
    expect(Math.max(...p.points.map((x) => x.pulses))).toBe(40);
    expect(p.points.some((x) => x.pulses === 0)).toBe(true);
  });

  it('increases for ramps', () => {
    const p = buildPatternPreview(cfg({ pattern: 'ramp', ramp_start_rate: 100, rate: 3000, duration_ms: 1000 }), 10)!;
    expect(p.points[9].pulses).toBeGreaterThan(p.points[0].pulses * 5);
  });
});

describe('formatting and logs', () => {
  it('renders missing values as an em dash', () => {
    expect(fmtInt(null)).toBe(DASH);
    expect(fmtUs(undefined)).toBe(DASH);
    expect(fmtUs(1520)).toBe('1.52 ms');
    expect(safeRatio(5, 0)).toBeNull();
  });

  it('maps events to log lines and skips progress noise', () => {
    expect(eventToLog({ seq: 1, time: null, offset_ms: null, type: 'progress', data: {} })).toBeNull();
    expect(eventToLog({ seq: 2, time: null, offset_ms: null, type: 'error', data: { code: 'timeout', message: 'SSH timed out', details: { hint: 'is the VM up?' } } })).toMatchObject({
      level: 'error',
      text: '[timeout] SSH timed out\nhint: is the VM up?',
    });
    expect(eventToLog({ seq: 3, time: null, offset_ms: null, type: 'state', data: { status: 'cancelled' } })?.level).toBe('warn');
  });
});

import { buildBuckets, bucketLabelFor, rangeLabel } from './histogram';
import { figureFormat } from './format';

describe('histogram', () => {
  const h = { unit: 'ns', upper_bounds_ns: [500, 1000, 2000, 4000, 8000, 16000, null], counts: [0, 0, 0, 3, 5, 0, 0] };
  it('keeps engine buckets, trims empty edges with one neighbour, and flags the deadline', () => {
    const b = buildBuckets(h, 5);
    expect(b.map((x) => x.label)).toEqual(['1–2 µs', '2–4 µs', '4–8 µs', '8–16 µs']);
    expect(b.reduce((a, x) => a + x.count, 0)).toBe(8);
    expect(b.find((x) => x.containsDeadline)?.label).toBe('4–8 µs');
    expect(b.filter((x) => x.aboveDeadline).map((x) => x.label)).toEqual(['8–16 µs']);
  });
  it('places a percentile in the bucket that contains it', () => {
    const b = buildBuckets(h, null);
    expect(bucketLabelFor(b, 5.5)).toBe('4–8 µs');
    expect(bucketLabelFor(b, null)).toBeNull();
    expect(rangeLabel(1024000, 2048000)).toBe('1.02–2.05 ms');
    expect(rangeLabel(2097152000, null)).toBe('≥ 2.1 s');
  });
});

describe('figureFormat', () => {
  it('locks the unit to the final value and ends on the exact formatted value', () => {
    const f = figureFormat('us', 3932.796);
    expect(f.unit).toBe('ms');
    expect(f.num(3932.796)).toBe('3.93');
    expect(f.num(500)).toBe('0.50');
    expect(figureFormat('pct2', 0.9995).num(0.9995)).toBe('99.95');
    expect(figureFormat('rate', 2000).unit).toBe('p/s');
  });
});

describe('safety stop and delivery definitions', () => {
  it('treats a safety stop as partial, never as a complete measurement', async () => {
    const { isPartial, isCompleteMeasurement, stopReasonText, STATUS_LABEL } = await import('./experiments');
    expect(isPartial('safety_stopped', true)).toBe(true);
    expect(isPartial('completed', true)).toBe(false);
    expect(isCompleteMeasurement({ status: 'safety_stopped', has_result: true, summary: {} } as never)).toBe(false);
    expect(STATUS_LABEL.safety_stopped).toBe('Safety stop');
    expect(stopReasonText('pulse_cap_reached')).toMatch(/max_pulses/);
    expect(stopReasonText('something_new')).toBe('something_new');
    expect(stopReasonText(null)).toBeNull();
  });

  it('computes end-to-end success over attempted pulses, not accepted ones', async () => {
    const { endToEndRatio } = await import('./experiments');
    expect(endToEndRatio({ end_to_end_ratio: 0.25, received: 1, attempted: 1 })).toBe(0.25);
    expect(endToEndRatio({ received: 4051, attempted: 10000 })).toBeCloseTo(0.4051);
    expect(endToEndRatio({ received: 0, attempted: 0 })).toBeNull();
    expect(endToEndRatio(null)).toBeNull();
  });
});
