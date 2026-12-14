// Configuration preview of the engine's deterministic send schedule
// (native/src/schedule.cpp). This is arithmetic on the configuration — it is
// NOT a measurement and must always be labelled as a preview.

import type { ExperimentConfig } from '../api/types';

export interface PreviewPoint {
  t_ms: number;
  pulses: number;
}

export interface PatternPreview {
  points: PreviewPoint[];
  binMs: number;
  windowMs: number;
  zoomed: boolean;
}

/** Number of scheduled pulses with target time < t (seconds), per the engine's formulas. */
function cumulative(c: ExperimentConfig, t: number): number {
  const T = c.duration_ms / 1000;
  const tt = Math.min(Math.max(t, 0), T);
  switch (c.pattern) {
    case 'constant':
      return Math.ceil(c.rate * tt - 1e-9);
    case 'burst': {
      const B = Math.max(1, c.burst_size);
      return Math.ceil((tt * c.rate) / B - 1e-9) * B;
    }
    case 'ramp': {
      const r0 = c.ramp_start_rate ?? c.rate;
      const n = r0 * tt + ((c.rate - r0) * tt * tt) / (2 * T);
      return Math.max(0, Math.ceil(n - 1e-9));
    }
  }
}

export function buildPatternPreview(c: ExperimentConfig, bins = 48): PatternPreview | null {
  if (!(c.rate > 0) || !(c.duration_ms > 0)) return null;
  if (c.pattern === 'ramp' && !(c.ramp_start_rate && c.ramp_start_rate > 0)) return null;
  if (c.pattern === 'burst' && !(c.burst_size >= 1)) return null;

  const T = c.duration_ms / 1000;
  let window = T;
  let zoomed = false;
  if (c.pattern === 'burst') {
    const period = Math.max(1, c.burst_size) / c.rate;
    if (T > period * 8) {
      window = period * 8;
      zoomed = true;
    }
  }
  const bin = window / bins;
  const points: PreviewPoint[] = [];
  for (let k = 0; k < bins; k++) {
    const a = k * bin;
    const b = (k + 1) * bin;
    points.push({ t_ms: +(a * 1000).toFixed(3), pulses: Math.max(0, cumulative(c, b) - cumulative(c, a)) });
  }
  return { points, binMs: bin * 1000, windowMs: window * 1000, zoomed };
}
