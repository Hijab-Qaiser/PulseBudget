import type { ReactNode } from 'react';
import { cx } from '../../lib/cx';

interface CardProps {
  children: ReactNode;
  className?: string;
  id?: string;
  'aria-label'?: string;
  as?: 'section' | 'div' | 'article';
  /** Remove the default padding (for panels that manage their own sections). */
  flush?: boolean;
  /** No container: content sits straight on the sheet. */
  bare?: boolean;
}

/**
 * A panel on the sheet: hairline edge, no shadow. Panels are the "shells" of
 * the helmet rule, so they arrive first when a page loads ([data-shell]).
 */
export function Card({ children, className, id, as: Comp = 'section', flush, bare, ...rest }: CardProps) {
  return (
    <Comp id={id} aria-label={rest['aria-label']} data-shell className={cx('relative min-w-0', !bare && 'panel', !flush && !bare && 'p-5', className)}>
      {children}
    </Comp>
  );
}

interface CardHeaderProps {
  title: ReactNode;
  /** Quiet context beside the title (a run name, a count). Not a tagline. */
  subtitle?: ReactNode;
  action?: ReactNode;
  className?: string;
  level?: 2 | 3;
}

/** Panel heading: title and its controls on one row. */
export function CardHeader({ title, subtitle, action, className, level = 2 }: CardHeaderProps) {
  const H = level === 2 ? 'h2' : 'h3';
  return (
    <div data-head className={cx('mb-4 flex min-h-[29px] flex-wrap items-center justify-between gap-x-4 gap-y-1.5', className)}>
      <div className="flex min-w-0 flex-1 items-baseline gap-2.5">
        <H className="shrink-0 text-[15px] leading-5 font-semibold tracking-[-0.01em] text-strong">{title}</H>
        {subtitle && <p className="min-w-0 truncate text-[13px] text-muted">{subtitle}</p>}
      </div>
      {action && <div className="flex max-w-full flex-wrap items-center gap-x-3 gap-y-1.5">{action}</div>}
    </div>
  );
}

/** Small label used to group content inside a panel. */
export function SectionLabel({ children, className, action }: { children: ReactNode; className?: string; action?: ReactNode }) {
  return (
    <div className={cx('mb-2 flex items-center justify-between gap-2', className)}>
      {/* Written in sentence case on purpose: CSS uppercase turns µ into a capital Mu that reads as "M". */}
      <p className="text-[13.5px] font-medium text-strong">{children}</p>
      {action}
    </div>
  );
}
