import { motion, useReducedMotion } from 'framer-motion';
import type { LatencyUs } from '../../api/types';
import { fmtNumber, fmtUs } from '../../lib/format';
import { cx } from '../../lib/cx';
import { EASE_OUT } from '../../lib/motion';

interface Mark { key: string; label: string; value: number; color: string; tail?: boolean }

const COLORS = { typical: '#8175ED', mid: '#2E86D6', tail: '#F34F7C', extreme: '#B8224B', bound: '#8A8398' };

/**
 * Exact engine percentiles on a logarithmic latency axis, with the deadline.
 * Shows how far the tail sits from typical latency; no values are derived
 * other than the ratios printed beside them.
 */
export function PercentileLadder({ latency, deadlineUs, compact = false }: { latency: LatencyUs; deadlineUs: number | null; compact?: boolean }) {
  const still = useReducedMotion();
  const marks: Mark[] = ([
    { key: 'min', label: 'Min', value: latency.min, color: COLORS.bound },
    { key: 'p50', label: 'P50', value: latency.p50, color: COLORS.typical },
    { key: 'p90', label: 'P90', value: latency.p90, color: COLORS.mid },
    { key: 'p95', label: 'P95', value: latency.p95, color: COLORS.mid },
    { key: 'p99', label: 'P99', value: latency.p99, color: COLORS.tail, tail: true },
    { key: 'p999', label: 'P99.9', value: latency.p999, color: COLORS.extreme, tail: true },
    { key: 'max', label: 'Max', value: latency.max, color: COLORS.bound, tail: true },
  ] as { key: string; label: string; value: number | null | undefined; color: string; tail?: boolean }[])
    .filter((m): m is Mark => typeof m.value === 'number' && Number.isFinite(m.value) && m.value > 0);

  if (marks.length < 2) return <p className="text-[13px] text-muted">Not enough latency samples for a percentile view.</p>;

  const lo = Math.min(...marks.map((m) => m.value)) / 1.3;
  const hi = Math.max(...marks.map((m) => m.value), deadlineUs ?? 0) * 1.3;
  const x = (v: number) => ((Math.log10(v) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo))) * 100;
  const p50 = latency.p50 ?? null;
  const p99 = latency.p99 ?? null;
  const tailRatio = p50 && p99 ? p99 / p50 : null;
  const ticks = [1, 10, 100, 1000, 10000, 100000, 1e6].filter((t) => t >= lo && t <= hi);

  return (
    <div>
      <div className="relative mx-2 h-14" role="img" aria-label={`Latency percentiles: ${marks.map((m) => `${m.label} ${fmtUs(m.value)}`).join(', ')}${deadlineUs ? `; deadline ${fmtUs(deadlineUs)}` : ''}`}>
        {/* track */}
        <div className="absolute inset-x-0 top-7 h-2 rounded-full bg-plum/[0.06]" />
        {p50 && p99 && (
          <motion.div
            className="absolute top-7 h-2 rounded-full bg-[linear-gradient(90deg,#8175ED,#F34F7C)]"
            style={{ left: `${x(p50)}%` }}
            initial={still ? false : { width: 0 }}
            animate={{ width: `${x(p99) - x(p50)}%` }}
            transition={{ duration: 0.8, ease: EASE_OUT, delay: 0.1 }}
            title="P50 to P99"
          />
        )}
        {deadlineUs != null && deadlineUs > 0 && (
          <div className="absolute top-3 bottom-1 border-l-2 border-dashed border-[#C98A0E]" style={{ left: `${x(deadlineUs)}%` }}>
            {/* Near the right end the label sits left of its line so it never overruns the card. */}
            <span className={cx('absolute -top-3 text-[11px] font-semibold whitespace-nowrap text-gold-800', x(deadlineUs) > 70 ? 'right-1' : 'left-1')}>Deadline {fmtUs(deadlineUs)}</span>
          </div>
        )}
        {marks.map((m, i) => (
          <motion.div
            key={m.key}
            className="absolute top-[22px] -ml-[7px]"
            initial={still ? false : { left: '0%', opacity: 0 }}
            animate={{ left: `${x(m.value)}%`, opacity: 1 }}
            transition={{ duration: 0.8, ease: EASE_OUT, delay: 0.05 * i }}
            title={`${m.label}: ${fmtUs(m.value)}`}
          >
            <span className="block size-3.5 rounded-full border-2 border-white shadow-[0_1px_3px_rgb(32_26_53/0.25)]" style={{ background: m.color }} />
          </motion.div>
        ))}
        {/* log axis */}
        {ticks.map((t) => (
          <span key={t} className={cx('absolute top-10 font-mono text-[10px] whitespace-nowrap text-subtle', x(t) > 92 ? '-translate-x-full' : x(t) < 6 ? '' : '-translate-x-1/2')} style={{ left: `${x(t)}%` }}>{fmtUs(t).replace('.0 ', ' ')}</span>
        ))}
      </div>

      <dl className={cx('mt-5 grid gap-y-3 rounded-2xl bg-white/55 py-3 ring-1 ring-plum/[0.06]', compact ? 'grid-cols-4' : 'grid-cols-4 lg:grid-cols-7')}>
        {marks.map((m) => (
          <div key={m.key} className="min-w-0 border-plum/[0.07] px-3 [&:not(:first-child)]:border-l">
            <dt className="flex items-center gap-1.5 text-[11.5px] font-medium text-muted">
              <span className="h-2.5 w-[3px] rounded-full" style={{ background: m.color }} aria-hidden />{m.label}
            </dt>
            <dd className={cx('tabular mt-1 font-mono text-[13px] font-semibold whitespace-nowrap', m.tail ? 'text-rose-700' : 'text-plum')}>{fmtUs(m.value)}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[12.5px] text-muted">
        {tailRatio && <span>Tail ratio P99 / P50 <strong className="font-mono font-medium text-plum">{fmtNumber(tailRatio, 1)}×</strong></span>}
        {deadlineUs && p99 ? <span>P99 uses <strong className={cx('font-mono font-medium', p99 > deadlineUs ? 'text-rose-700' : 'text-plum')}>{fmtNumber((p99 / deadlineUs) * 100, 1)}%</strong> of the deadline</span> : null}
        {deadlineUs && latency.max ? <span>Max is <strong className={cx('font-mono font-medium', latency.max > deadlineUs ? 'text-rose-700' : 'text-plum')}>{fmtNumber(latency.max / deadlineUs, 2)}×</strong> the deadline</span> : null}
      </div>
    </div>
  );
}
