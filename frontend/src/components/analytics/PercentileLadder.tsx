import { useLayoutEffect, useRef } from 'react';
import type { LatencyUs } from '../../api/types';
import { fmtNumber, fmtUs } from '../../lib/format';
import { EASE, MK } from '../../motion/kit';
import { still } from '../../motion/presence';
import { cx } from '../../lib/cx';

interface Mark { key: string; label: string; value: number }

/**
 * Exact engine percentiles on a logarithmic latency axis, with the deadline.
 * Shows how far the tail sits from typical latency; no values are derived
 * other than the ratios printed beside them.
 */
export function PercentileLadder({ latency, deadlineUs, compact = false }: { latency: LatencyUs; deadlineUs: number | null; compact?: boolean }) {
  const marks: Mark[] = ([
    { key: 'min', label: 'Min', value: latency.min },
    { key: 'p50', label: 'P50', value: latency.p50 },
    { key: 'p90', label: 'P90', value: latency.p90 },
    { key: 'p95', label: 'P95', value: latency.p95 },
    { key: 'p99', label: 'P99', value: latency.p99 },
    { key: 'p999', label: 'P99.9', value: latency.p999 },
    { key: 'max', label: 'Max', value: latency.max },
  ] as { key: string; label: string; value: number | null | undefined }[])
    .filter((m): m is Mark => typeof m.value === 'number' && Number.isFinite(m.value) && m.value > 0);

  const p50 = latency.p50 ?? null;
  const p99 = latency.p99 ?? null;

  // The P50 to P99 span draws out from P50; the marks then settle one after another.
  const axis = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = axis.current;
    if (!el || still()) return;
    el.querySelector('[data-span]')?.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 480, delay: 80, easing: EASE, fill: 'backwards' });
    el.querySelectorAll('[data-mark]').forEach((mark, i) =>
      mark.animate([{ opacity: 0, transform: 'scaleY(0.4)' }, { opacity: 1, transform: 'none' }], { duration: MK.piece, delay: 120 + i * 30, easing: MK.settle, fill: 'backwards' }));
  }, [p50, p99]);

  if (marks.length < 2) return <p className="text-[13.5px] text-muted">Not enough latency samples for a percentile view.</p>;

  const lo = Math.min(...marks.map((m) => m.value)) / 1.3;
  const hi = Math.max(...marks.map((m) => m.value), deadlineUs ?? 0) * 1.3;
  const x = (v: number) => ((Math.log10(v) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo))) * 100;
  const tailRatio = p50 && p99 ? p99 / p50 : null;
  const ticks = [1, 10, 100, 1000, 10000, 100000, 1e6].filter((t) => t >= lo && t <= hi);
  const late = (v: number) => deadlineUs != null && deadlineUs > 0 && v > deadlineUs;

  return (
    <div>
      <div ref={axis} data-row className="relative mx-1 h-14" role="img" aria-label={`Latency percentiles: ${marks.map((m) => `${m.label} ${fmtUs(m.value)}`).join(', ')}${deadlineUs ? `; deadline ${fmtUs(deadlineUs)}` : ''}`}>
        {/* track */}
        <div className="absolute inset-x-0 top-[30px] h-px bg-line-strong" />
        {p50 && p99 && (
          <div
            data-span
            className="absolute top-[29px] h-[3px] origin-left bg-s1"
            style={{ left: `${x(p50)}%`, width: `${x(p99) - x(p50)}%` }}
            title="P50 to P99"
          />
        )}
        {deadlineUs != null && deadlineUs > 0 && (
          <div className="absolute top-3 bottom-1 border-l border-dashed border-warn" style={{ left: `${x(deadlineUs)}%` }}>
            {/* Near the right end the label sits left of its line so it never overruns the card. */}
            <span className={cx('absolute -top-3 text-[13px] whitespace-nowrap text-warn', x(deadlineUs) > 70 ? 'right-1' : 'left-1')}>Deadline {fmtUs(deadlineUs)}</span>
          </div>
        )}
        {marks.map((m) => (
          <span
            key={m.key}
            data-mark
            className={cx('absolute top-6 -ml-px h-[13px] w-0.5', late(m.value) ? 'bg-warn' : 'bg-strong')}
            style={{ left: `${x(m.value)}%` }}
            title={`${m.label}: ${fmtUs(m.value)}`}
          />
        ))}
        {/* log axis */}
        {ticks.map((t) => (
          <span key={t} className={cx('tabular absolute top-10 text-[13px] whitespace-nowrap text-quiet', x(t) > 92 ? '-translate-x-full' : x(t) < 6 ? '' : '-translate-x-1/2')} style={{ left: `${x(t)}%` }}>{fmtUs(t).replace('.0 ', ' ')}</span>
        ))}
      </div>

      <dl className={cx('mt-4 grid gap-x-4 gap-y-3', compact ? 'grid-cols-4' : 'grid-cols-4 lg:grid-cols-7')}>
        {marks.map((m) => (
          <div key={m.key} data-row className="min-w-0">
            <dt className="text-[13px] text-muted">{m.label}</dt>
            <dd className={cx('tabular mt-0.5 text-[14px] font-medium whitespace-nowrap', late(m.value) ? 'text-warn' : 'text-strong')}>{fmtUs(m.value)}</dd>
          </div>
        ))}
      </dl>

      <div data-row className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-line pt-3 text-[13.5px] text-muted">
        {tailRatio && <span>Tail ratio P99 / P50 <strong className="tabular font-medium text-strong">{fmtNumber(tailRatio, 1)}×</strong></span>}
        {deadlineUs && p99 ? <span>P99 uses <strong className={cx('tabular font-medium', p99 > deadlineUs ? 'text-warn' : 'text-strong')}>{fmtNumber((p99 / deadlineUs) * 100, 1)}%</strong> of the deadline</span> : null}
        {deadlineUs && latency.max ? <span>Max is <strong className={cx('tabular font-medium', latency.max > deadlineUs ? 'text-warn' : 'text-strong')}>{fmtNumber(latency.max / deadlineUs, 2)}×</strong> the deadline</span> : null}
      </div>
    </div>
  );
}
