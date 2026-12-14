import type { ProgressData } from '../api/types';

/** Largest gap between the two series relative to the sent count (0 = the lines coincide). */
export function maxRelativeGap(progress: ProgressData[]): number {
  let gap = 0;
  for (const p of progress) if (p.sent_ok > 0) gap = Math.max(gap, Math.abs(p.sent_ok - p.received) / p.sent_ok);
  return gap;
}
