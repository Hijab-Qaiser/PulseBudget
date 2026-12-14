import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cx } from '../../lib/cx';
import { ApiError } from '../../api/client';
import { TONE_BG, TONE_TEXT, type Tone } from '../../lib/tones';

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('skeleton', className)} aria-hidden />;
}

export function SkeletonRows({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    <div className={cx('space-y-2', className)} role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-8 w-full" />
      ))}
    </div>
  );
}

interface EmptyStateProps {
  /** @deprecated Empty states are plain words; the icon is not drawn. */
  icon?: LucideIcon;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}

/** Nothing to show yet: one line saying so, and the way forward if there is one. */
export function EmptyState({ title, children, action, className }: EmptyStateProps) {
  return (
    <div className={cx('flex flex-col items-center justify-center px-6 py-8 text-center', className)}>
      <p className="text-[14px] font-medium text-ink">{title}</p>
      {children && <div className="mt-1 max-w-sm text-[13.5px] leading-relaxed text-muted">{children}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, title = 'Something went wrong', action, className }: {
  error: unknown;
  title?: string;
  action?: ReactNode;
  className?: string;
}) {
  const api = error instanceof ApiError ? error : null;
  const message = api?.message ?? (error instanceof Error ? error.message : String(error));
  return (
    <div role="alert" className={cx('rounded-ctl bg-bad-bg px-3.5 py-3 text-[13.5px]', className)}>
      <p className="font-semibold text-bad">{title}</p>
      <p className="mt-0.5 text-ink">
        {message}
        {api && api.code && !api.isNetwork && <span className="ml-1 font-mono text-[13px] text-muted">({api.code})</span>}
      </p>
      {api?.hint && <p className="mt-1 text-muted">{api.hint}</p>}
      {action && <div className="mt-2.5">{action}</div>}
    </div>
  );
}

/** Inline notice used for warnings, partial results and environment states. */
export function Notice({ tone = 'warn', title, children, action, className, role = 'note' }: {
  tone?: Tone;
  /** @deprecated Notices are words on a tint; the icon is not drawn. */
  icon?: LucideIcon;
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
  role?: 'note' | 'status' | 'alert';
}) {
  const t = tone;
  return (
    <div role={role} className={cx('rounded-ctl px-3.5 py-2.5 text-[13.5px] leading-relaxed', TONE_BG[t], className)}>
      <p className={cx('font-semibold', TONE_TEXT[t])}>{title}</p>
      {children && <div className="mt-0.5 text-ink">{children}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
