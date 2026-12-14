import type { ReactNode } from 'react';
import { CircleAlert, type LucideIcon } from 'lucide-react';
import { cx } from '../../lib/cx';
import { ApiError } from '../../api/client';

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('skeleton', className)} aria-hidden />;
}

export function SkeletonRows({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    <div className={cx('space-y-2.5', className)} role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-9 w-full" />
      ))}
    </div>
  );
}

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({ icon: Icon, title, children, action, className }: EmptyStateProps) {
  return (
    <div className={cx('flex flex-col items-center justify-center rounded-tile border border-dashed border-line px-6 py-8 text-center', className)}>
      <span className="mb-3 grid size-10 place-items-center rounded-xl border border-line bg-card text-muted shadow-card" aria-hidden>
        <Icon className="size-[18px]" strokeWidth={2} />
      </span>
      <p className="text-sm font-semibold text-plum">{title}</p>
      {children && <div className="mt-1 max-w-sm text-[13px] leading-relaxed text-muted">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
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
    <div role="alert" className={cx('flex items-start gap-3 rounded-tile border border-rose/20 bg-rose-50/70 p-4 text-sm', className)}>
      <CircleAlert className="mt-0.5 size-4 shrink-0 text-rose-700" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-rose-700">{title}</p>
        <p className="mt-0.5 text-[13px] text-plum/85">
          {message}
          {api && api.code && !api.isNetwork && <span className="ml-1 font-mono text-[11.5px] text-muted">({api.code})</span>}
        </p>
        {api?.hint && <p className="mt-1 text-[13px] text-muted">{api.hint}</p>}
        {action && <div className="mt-3">{action}</div>}
      </div>
    </div>
  );
}

/** Inline notice used for warnings, partial results and environment states. */
export function Notice({ tone = 'gold', icon: Icon, title, children, action, className, role = 'note' }: {
  tone?: 'gold' | 'rose' | 'sky' | 'mint';
  icon?: LucideIcon;
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
  role?: 'note' | 'status' | 'alert';
}) {
  const t = {
    gold: { box: 'border-gold/45 bg-gold-50', title: 'text-gold-800', icon: 'text-gold-800' },
    rose: { box: 'border-rose/20 bg-rose-50/70', title: 'text-rose-700', icon: 'text-rose-700' },
    sky: { box: 'border-sky/25 bg-sky-50', title: 'text-sky-700', icon: 'text-sky-700' },
    mint: { box: 'border-mint/25 bg-mint-50', title: 'text-mint-700', icon: 'text-mint-700' },
  }[tone];
  return (
    <div role={role} className={cx('flex items-start gap-3 rounded-tile border px-4 py-3', t.box, className)}>
      {Icon && <Icon className={cx('mt-0.5 size-4 shrink-0', t.icon)} aria-hidden strokeWidth={2.2} />}
      <div className="min-w-0 flex-1 text-[13px] leading-relaxed">
        <p className={cx('font-semibold', t.title)}>{title}</p>
        {children && <div className="mt-0.5 text-plum/80">{children}</div>}
        {action && <div className="mt-2.5">{action}</div>}
      </div>
    </div>
  );
}
