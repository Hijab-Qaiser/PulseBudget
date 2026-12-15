import { useLayoutEffect, useRef } from 'react';
import type { MetricsResponse } from '../../api/types';
import { fmtInt, fmtPct, fmtUs, safeRatio } from '../../lib/format';
import { EASE } from '../../motion/kit';
import { still } from '../../motion/presence';
import { cx } from '../../lib/cx';
import { AnimatedFigure } from '../motion/AnimatedNumber';

/**
 * Deadline analysis. Misses are never hidden or rounded away: a non-zero count
 * is always shown in the attention ink, and a zero count is stated as measured,
 * not implied.
 */
export function DeadlineCard({ metrics }: { metrics: MetricsResponse }) {
  const m = metrics.measured;
  const ratio = metrics.derived.deadline_violation_ratio ?? safeRatio(m.deadline_violations, m.received);
  const within = m.received - m.deadline_violations;
  const missed = m.deadline_violations > 0;
  const p99 = m.latency_us.p99;
  const headroom = p99 !== null && m.deadline_threshold_us > 0 ? 1 - p99 / m.deadline_threshold_us : null;
  // The bar shows the miss share; tiny non-zero shares keep a visible sliver.
  const missPct = ratio === null ? 0 : ratio === 0 ? 0 : Math.max(ratio * 100, 0.6);

  // The late share grows out of the right-hand end it is measured from.
  const late = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = late.current;
    if (!el || still()) return;
    el.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 480, delay: 100, easing: EASE, fill: 'backwards' });
  }, [missPct]);

  return (
    <div>
      <div data-row className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div>
          <p className="text-[13.5px] text-muted">Pulses received after the deadline</p>
          <p className={cx('mt-1 flex items-baseline gap-2 text-[20px] leading-7 font-semibold tracking-[-0.01em]', missed ? 'text-warn' : 'text-strong')}>
            <AnimatedFigure value={m.deadline_violations} kind="int" />
            <span className="text-[13.5px] font-normal tracking-normal text-muted">of {fmtInt(m.received)}</span>
          </p>
        </div>
        <p className={cx('tabular text-[13.5px]', missed ? 'font-medium text-warn' : 'text-muted')}>{fmtPct(ratio, 2)} missed</p>
      </div>

      <div data-row className="mt-3" role="img" aria-label={`${fmtInt(within)} within the deadline, ${fmtInt(m.deadline_violations)} late`}>
        <div className="flex h-1.5 overflow-hidden rounded-[2px] bg-sel">
          <div ref={late} className="ml-auto h-full origin-right bg-warn" style={{ width: `${missPct}%` }} />
        </div>
        <div className="mt-1.5 flex justify-between text-[13px] text-muted">
          <span><span className="tabular font-medium text-ink">{fmtInt(within)}</span> within deadline</span>
          <span><span className={cx('tabular font-medium', missed ? 'text-warn' : 'text-ink')}>{fmtInt(m.deadline_violations)}</span> late</span>
        </div>
      </div>

      <dl data-row className="mt-4 grid grid-cols-3 gap-3 border-t border-line pt-3 text-[13.5px]">
        <div>
          <dt className="text-muted">Deadline</dt>
          <dd className="tabular mt-0.5 font-medium text-strong">{fmtUs(m.deadline_threshold_us)}</dd>
        </div>
        <div>
          <dt className="text-muted">P99 vs deadline</dt>
          <dd className={cx('tabular mt-0.5 font-medium', headroom !== null && headroom < 0 ? 'text-warn' : 'text-strong')}>
            {p99 === null ? '—' : `${fmtPct(p99 / m.deadline_threshold_us, 0)}`}
          </dd>
        </div>
        <div>
          <dt className="text-muted">Max vs deadline</dt>
          <dd className={cx('tabular mt-0.5 font-medium', (m.latency_us.max ?? 0) > m.deadline_threshold_us ? 'text-warn' : 'text-strong')}>
            {m.latency_us.max === null ? '—' : `${(m.latency_us.max / m.deadline_threshold_us).toFixed(1)}×`}
          </dd>
        </div>
      </dl>
      <p data-row className="mt-3 text-[13px] leading-relaxed text-muted">
        Counted by the engine per received pulse (send → receive latency above the configured threshold). Pulses never observed are counted separately, not as misses.
      </p>
    </div>
  );
}
