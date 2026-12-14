// Display formatting. Missing values render as an em dash, never a guess.

export const DASH = '—';

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function fmtInt(v: number | null | undefined): string {
  return isNum(v) ? Math.round(v).toLocaleString('en-US') : DASH;
}

export function fmtCompact(v: number | null | undefined): string {
  if (!isNum(v)) return DASH;
  if (Math.abs(v) < 10000) return Math.round(v).toLocaleString('en-US');
  return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(v);
}

export function fmtNumber(v: number | null | undefined, digits = 1): string {
  return isNum(v) ? v.toLocaleString('en-US', { maximumFractionDigits: digits }) : DASH;
}

/** Microseconds with an adaptive unit: 12.3 µs, 1.24 ms, 2.10 s. */
export function fmtUs(v: number | null | undefined): string {
  if (!isNum(v)) return DASH;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)} s`;
  if (v >= 1000) return `${(v / 1000).toFixed(2)} ms`;
  if (v >= 100) return `${v.toFixed(0)} µs`;
  return `${v.toFixed(1)} µs`;
}

export function fmtMs(v: number | null | undefined): string {
  if (!isNum(v)) return DASH;
  if (v >= 60_000) return `${(v / 60_000).toFixed(1)} min`;
  if (v >= 1000) return `${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)} s`;
  return `${Math.round(v)} ms`;
}

export function fmtRate(v: number | null | undefined): string {
  return isNum(v) ? `${fmtCompact(v)} p/s` : DASH;
}

export function fmtPct(v: number | null | undefined, digits = 1): string {
  return isNum(v) ? `${(v * 100).toFixed(digits)}%` : DASH;
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return DASH;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return DASH;
  return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function fmtClock(iso: string | null | undefined): string {
  if (!iso) return '--:--:--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--:--';
  return d.toLocaleTimeString('en-GB', { hour12: false });
}

export function shortId(id: string): string {
  return id.slice(0, 8);
}

/** Ratio helper that never divides by zero. */
export function safeRatio(num: number | null | undefined, den: number | null | undefined): number | null {
  return isNum(num) && isNum(den) && den > 0 ? num / den : null;
}

export const PATTERN_LABEL: Record<string, string> = { constant: 'Constant', burst: 'Burst', ramp: 'Ramp' };

// --- Unit-locked figures for animated counters --------------------------------
// The unit is chosen from the *final* value so it never changes mid-animation,
// and the last frame is always the exact formatted value.

export type FigureKind = 'int' | 'us' | 'pct' | 'pct2' | 'rate' | 'ms' | 'compact';

export interface FigureFormat {
  unit: string | null;
  /** Formats the numeric part of any intermediate value in the final unit. */
  num: (v: number) => string;
}

export function figureFormat(kind: FigureKind, final: number): FigureFormat {
  const loc = (v: number, d: number) => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  switch (kind) {
    case 'int':
      return { unit: null, num: (v) => Math.round(v).toLocaleString('en-US') };
    case 'compact': {
      if (Math.abs(final) < 10000) return { unit: null, num: (v) => Math.round(v).toLocaleString('en-US') };
      const [scale, suffix] = Math.abs(final) >= 1e6 ? [1e6, 'M'] : [1e3, 'K'];
      return { unit: suffix, num: (v) => loc(v / scale, 1) };
    }
    case 'us': {
      if (final >= 1e6) return { unit: 's', num: (v) => (v / 1e6).toFixed(2) };
      if (final >= 1000) return { unit: 'ms', num: (v) => (v / 1000).toFixed(2) };
      if (final >= 100) return { unit: 'µs', num: (v) => v.toFixed(0) };
      return { unit: 'µs', num: (v) => v.toFixed(1) };
    }
    case 'ms': {
      if (final >= 60000) return { unit: 'min', num: (v) => (v / 60000).toFixed(1) };
      if (final >= 1000) return { unit: 's', num: (v) => (v / 1000).toFixed(final % 1000 === 0 ? 0 : 1) };
      return { unit: 'ms', num: (v) => Math.round(v).toString() };
    }
    case 'pct':
      return { unit: '%', num: (v) => (v * 100).toFixed(1) };
    case 'pct2':
      return { unit: '%', num: (v) => (v * 100).toFixed(2) };
    case 'rate': {
      if (Math.abs(final) < 10000) return { unit: 'p/s', num: (v) => Math.round(v).toLocaleString('en-US') };
      const [scale, suffix] = Math.abs(final) >= 1e6 ? [1e6, 'M p/s'] : [1e3, 'K p/s'];
      return { unit: suffix, num: (v) => loc(v / scale, 1) };
    }
  }
}

/** "22.9 µs" → ["22.9", "µs"]; strings without a unit are returned whole. */
export function splitUnit(v: string): [string, string | null] {
  const m = /^(-?[\d.,]+)\s+(\S.*)$/.exec(v);
  return m ? [m[1], m[2]] : [v, null];
}
