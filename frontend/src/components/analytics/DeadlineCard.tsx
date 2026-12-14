import { motion, useReducedMotion } from 'framer-motion';
import { Hourglass } from 'lucide-react';
import type { MetricsResponse } from '../../api/types';
import { fmtInt, fmtPct, fmtUs, safeRatio } from '../../lib/format';
import { DURATION, EASE_OUT } from '../../lib/motion';
import { cx } from '../../lib/cx';
import { AnimatedFigure } from '../motion/AnimatedNumber';

/**
 * Deadline analysis. Misses are never hidden or rounded away: a non-zero count
 * is always shown in gold, and a zero count is stated as measured, not implied.
 */
export function DeadlineCard({ metrics }: { metrics: MetricsResponse }) {
  const reduce = useReducedMotion();
  const m = metrics.measured;
  const ratio = metrics.derived.deadline_violation_ratio ?? safeRatio(m.deadline_violations, m.received);
  const within = m.received - m.deadline_violations;
  const missed = m.deadline_violations > 0;
  const p99 = m.latency_us.p99;
  const headroom = p99 !== null && m.deadline_threshold_us > 0 ? 1 - p99 / m.deadline_threshold_us : null;
  // The bar shows the miss share; tiny non-zero shares keep a visible sliver.
  const missPct = ratio === null ? 0 : ratio === 0 ? 0 : Math.max(ratio * 100, 0.6);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[12.5px] text-muted">Pulses received after the deadline</p>
          <p className={cx('mt-1 flex items-baseline gap-2 text-[34px] leading-none font-semibold tracking-[-0.02em]', missed ? 'text-gold-800' : 'text-plum')}>
            <AnimatedFigure value={m.deadline_violations} kind="int" />
            <span className="text-[14px] font-medium text-muted">of {fmtInt(m.received)}</span>
          </p>
        </div>
        <span className={cx('inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-semibold ring-1 ring-inset', missed ? 'bg-gold-50 text-gold-800 ring-gold/35' : 'bg-mint-50 text-mint-700 ring-mint/25')}>
          <Hourglass className="size-3.5" aria-hidden /> {fmtPct(ratio, 2)} missed
        </span>
      </div>

      <div className="mt-4" role="img" aria-label={`${fmtInt(within)} within the deadline, ${fmtInt(m.deadline_violations)} late`}>
        <div className="flex h-3 overflow-hidden rounded-full bg-mint/25">
          <motion.div
            className="ml-auto h-full rounded-full bg-[linear-gradient(90deg,#f6c56b,#e8a21a)]"
            initial={reduce ? false : { width: 0 }}
            animate={{ width: `${missPct}%` }}
            transition={{ duration: DURATION.chart, ease: EASE_OUT, delay: 0.1 }}
          />
        </div>
        <div className="mt-1.5 flex justify-between text-[12px] text-muted">
          <span><span className="tabular font-medium text-mint-700">{fmtInt(within)}</span> within deadline</span>
          <span><span className={cx('tabular font-medium', missed ? 'text-gold-800' : 'text-muted')}>{fmtInt(m.deadline_violations)}</span> late</span>
        </div>
      </div>

      <dl className="mt-5 grid grid-cols-3 gap-3 border-t border-line-soft pt-4 text-[12.5px]">
        <div>
          <dt className="text-muted">Deadline</dt>
          <dd className="tabular mt-0.5 font-mono font-medium text-plum">{fmtUs(m.deadline_threshold_us)}</dd>
        </div>
        <div>
          <dt className="text-muted">P99 vs deadline</dt>
          <dd className={cx('tabular mt-0.5 font-mono font-medium', headroom !== null && headroom < 0 ? 'text-gold-800' : 'text-plum')}>
            {p99 === null ? '—' : `${fmtPct(p99 / m.deadline_threshold_us, 0)}`}
          </dd>
        </div>
        <div>
          <dt className="text-muted">Max vs deadline</dt>
          <dd className={cx('tabular mt-0.5 font-mono font-medium', (m.latency_us.max ?? 0) > m.deadline_threshold_us ? 'text-gold-800' : 'text-plum')}>
            {m.latency_us.max === null ? '—' : `${(m.latency_us.max / m.deadline_threshold_us).toFixed(1)}×`}
          </dd>
        </div>
      </dl>
      <p className="mt-3 text-[12px] leading-relaxed text-subtle">
        Counted by the engine per received pulse (send → receive latency above the configured threshold). Pulses never observed are counted separately, not as misses.
      </p>
    </div>
  );
}
