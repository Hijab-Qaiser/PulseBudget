import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cx } from '../../lib/cx';
import { TONE_TEXT, type Tone } from '../../lib/tones';
import { InfoTip } from './InfoTip';
import { Skeleton } from './States';
import { AnimatedFigure } from '../motion/AnimatedNumber';
import { splitUnit, type FigureKind } from '../../lib/format';

/** Tabular number with its unit set smaller and quieter. */
export function Figure({ value, className, unitClassName }: { value: string; className?: string; unitClassName?: string }) {
  const [num, unit] = splitUnit(value);
  return (
    <span className={cx('tabular font-semibold text-strong', className)}>
      <span>{num}</span>
      {unit && <span className={cx('ml-1 text-[0.62em] font-medium text-muted', unitClassName)}>{unit}</span>}
    </span>
  );
}

interface MetricTileProps {
  label: string;
  /** Pre-formatted value; an em dash for unavailable values. Ignored when `figure` is given. */
  value?: string;
  /** Numeric value; rolls when it changes. */
  figure?: { value: number | null | undefined; kind: FigureKind; countUp?: boolean };
  /** @deprecated Readings carry no icon. */
  icon?: LucideIcon;
  /** Ink of the figure: plain unless the reading needs attention. */
  tone?: Tone;
  sub?: ReactNode;
  help?: ReactNode;
  loading?: boolean;
  footer?: ReactNode;
  size?: 'md' | 'sm';
  className?: string;
}

/**
 * One reading: a label, a quiet number, a line of context. No box of its own;
 * put several in a <StatStrip> so they read as one surface cut into pieces.
 * (div.relative keeps label and value together for assistive tech and tests.)
 */
export function MetricTile({ label, value = '—', figure, tone = 'plain', sub, help, loading, footer, size = 'md', className }: MetricTileProps) {
  return (
    <div data-row className={cx('relative flex min-w-0 flex-col bg-card', size === 'md' ? 'px-5 py-4' : 'px-4 py-3', className)}>
      <div className="flex min-w-0 items-center gap-1.5">
        <p className="truncate text-[13.5px] text-muted">{label}</p>
        {help && <InfoTip label={`About ${label}`}>{help}</InfoTip>}
      </div>
      {loading ? (
        <Skeleton className={size === 'md' ? 'mt-1.5 h-6 w-20' : 'mt-1.5 h-5 w-14'} />
      ) : (
        <p className={cx('mt-1 font-semibold tracking-[-0.01em]', size === 'md' ? 'text-[22px] leading-8' : 'text-[16px] leading-6', TONE_TEXT[tone])}>
          {figure ? <AnimatedFigure value={figure.value} kind={figure.kind} /> : <Figure value={value} className={TONE_TEXT[tone]} />}
        </p>
      )}
      {sub && <p className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-muted">{sub}</p>}
      {footer && <div className="mt-1.5">{footer}</div>}
    </div>
  );
}

/**
 * A row of readings as one rounded rectangle cut into pieces by hairlines:
 * only the outer corners are round, and it wraps cleanly on narrow screens.
 */
export function StatStrip({ children, className, 'aria-label': label }: { children: ReactNode; className?: string; 'aria-label'?: string }) {
  return (
    <section data-shell aria-label={label} className={cx('stat-strip grid gap-px overflow-hidden rounded-panel border border-line bg-card', className)}>
      {children}
    </section>
  );
}
