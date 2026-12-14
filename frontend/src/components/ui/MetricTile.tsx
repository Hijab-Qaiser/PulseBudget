import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cx } from '../../lib/cx';
import { TONE_ICON, type Tone } from '../../lib/tones';
import { InfoTip } from './InfoTip';
import { Skeleton } from './States';
import { AnimatedFigure } from '../motion/AnimatedNumber';
import { splitUnit, type FigureKind } from '../../lib/format';

/** Big tabular number with its unit set smaller and quieter. */
export function Figure({ value, className, unitClassName }: { value: string; className?: string; unitClassName?: string }) {
  const [num, unit] = splitUnit(value);
  return (
    <span className={cx('tabular font-display font-semibold tracking-[-0.02em] text-plum', className)}>
      <span>{num}</span>
      {unit && <span className={cx('ml-1 font-sans text-[0.5em] font-medium tracking-normal text-muted', unitClassName)}>{unit}</span>}
    </span>
  );
}

interface MetricTileProps {
  label: string;
  /** Pre-formatted value; an em dash for unavailable values. Ignored when `figure` is given. */
  value?: string;
  /** Animated numeric value (counts to the exact measured value). */
  figure?: { value: number | null | undefined; kind: FigureKind; countUp?: boolean };
  icon: LucideIcon;
  tone: Tone;
  sub?: ReactNode;
  help?: ReactNode;
  loading?: boolean;
  footer?: ReactNode;
  delay?: number;
  size?: 'md' | 'sm';
  className?: string;
}

/** KPI tile: white surface, a small tone-coded icon, one prominent figure. */
export function MetricTile({ label, value = '—', figure, icon: Icon, tone, sub, help, loading, footer, size = 'md', className }: MetricTileProps) {
  return (
    <div
      className={cx(
        'relative flex flex-col rounded-card border border-line/80 bg-card shadow-card transition-colors hover:border-plum/15',
        size === 'md' ? 'min-h-[132px] p-5' : 'min-h-[104px] p-4',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <p className="line-clamp-2 text-[13px] leading-snug font-medium text-muted">{label}</p>
          {help && <InfoTip label={`About ${label}`}>{help}</InfoTip>}
        </div>
        <span className={cx('grid shrink-0 place-items-center rounded-lg', size === 'md' ? 'size-7' : 'size-6', TONE_ICON[tone])} aria-hidden>
          <Icon className={size === 'md' ? 'size-3.5' : 'size-3'} strokeWidth={2.4} />
        </span>
      </div>
      <div className="mt-auto pt-3">
        {loading ? (
          <Skeleton className={size === 'md' ? 'h-8 w-24' : 'h-6 w-16'} />
        ) : (
          <p className={cx('font-display font-semibold tracking-[-0.02em] text-plum', size === 'md' ? 'text-[30px] leading-9' : 'text-[22px] leading-7')}>
            {figure ? <AnimatedFigure value={figure.value} kind={figure.kind} countUp={figure.countUp} /> : <Figure value={value} />}
          </p>
        )}
        {sub && <p className="mt-1 line-clamp-2 text-[12px] leading-snug text-muted">{sub}</p>}
      </div>
      {footer && <div className="mt-2">{footer}</div>}
    </div>
  );
}
