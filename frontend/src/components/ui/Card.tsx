import { motion, useReducedMotion } from 'framer-motion';
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cx } from '../../lib/cx';
import { EASE_OUT } from '../../lib/motion';
import { useTilt } from '../../lib/useTilt';
import type { Tone } from '../../lib/tones';

export type { Tone };

export type Surface = 'glass' | 'solid' | 'ink' | 'open';

const SURFACE: Record<Surface, string> = {
  glass: 'glass glass-sheen edge-light',
  solid: 'glass-solid',
  ink: 'glass-ink glass-sheen',
  open: '',
};

interface CardProps {
  children: ReactNode;
  className?: string;
  /** glass: composition panel · solid: data panel (default) · ink: signature violet · open: no container */
  surface?: Surface;
  /** Legacy tint (gold marks the synthetic run panel). */
  tone?: Tone;
  delay?: number;
  id?: string;
  'aria-label'?: string;
  as?: 'section' | 'div' | 'article';
  /** Remove the default padding (for panels that manage their own sections). */
  flush?: boolean;
  /** Pointer-responsive tilt (non-data panels only). */
  tilt?: number;
}

export function Card({ children, className, surface = 'solid', tone, delay = 0, id, as = 'section', flush, tilt = 0, ...rest }: CardProps) {
  const Comp = motion[as];
  const still = useReducedMotion();
  const { ref: tiltRef, style: tiltStyle, onPointerMove, onPointerLeave } = useTilt(tilt);
  const interactive = surface === 'glass' || surface === 'ink' || tilt > 0;
  return (
    <Comp
      ref={tiltRef as React.Ref<HTMLDivElement>}
      id={id}
      aria-label={rest['aria-label']}
      initial={still ? false : { opacity: 0, y: 14, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.55, delay: Math.min(delay, 0.4) + 0.12, ease: EASE_OUT }}
      style={tilt ? tiltStyle : undefined}
      onPointerMove={interactive ? onPointerMove : undefined}
      onPointerLeave={interactive ? onPointerLeave : undefined}
      className={cx(
        'relative',
        SURFACE[surface],
        tone === 'gold' && surface !== 'open' && '!bg-[linear-gradient(160deg,rgb(255_248_232/0.95),rgb(255_255_255/0.85))] ring-1 ring-gold/40',
        !flush && surface !== 'open' && 'p-5 sm:p-7',
        className,
      )}
    >
      {children}
    </Comp>
  );
}

interface CardHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Mono index, e.g. "02". */
  eyebrow?: ReactNode;
  /** @deprecated Decorative heading icons were removed from the design language; kept for API compatibility. */
  icon?: LucideIcon;
  tone?: Tone;
  action?: ReactNode;
  className?: string;
  level?: 2 | 3;
  /** Light text for the ink surface. */
  inverse?: boolean;
}

export function CardHeader({ title, subtitle, eyebrow, action, className, level = 2, inverse }: CardHeaderProps) {
  const H = level === 2 ? 'h2' : 'h3';
  return (
    <div className={cx('mb-6 flex flex-wrap items-start justify-between gap-x-4 gap-y-2', className)}>
      <div className="min-w-[11rem] flex-1">
        {eyebrow && <p className={cx('eyebrow mb-1.5', inverse && '!text-white/60')}>{eyebrow}</p>}
        <H className={cx('text-[18px] leading-6 font-semibold tracking-[-0.025em]', inverse ? 'text-white' : 'text-plum')}>{title}</H>
        {subtitle && <p className={cx('mt-1 text-[13.5px] leading-5', inverse ? 'text-white/72' : 'text-muted')}>{subtitle}</p>}
      </div>
      {action && <div className="flex max-w-full flex-wrap items-center gap-2">{action}</div>}
    </div>
  );
}

/** Small label used to group content inside a panel. */
export function SectionLabel({ children, className, action }: { children: ReactNode; className?: string; action?: ReactNode }) {
  return (
    <div className={cx('mb-3 flex items-center justify-between gap-2', className)}>
      {/* Written in sentence case on purpose: CSS uppercase turns µ into a capital Mu that reads as "M". */}
      <p className="text-[12.5px] font-semibold tracking-[-0.005em] text-plum/70">{children}</p>
      {action}
    </div>
  );
}
