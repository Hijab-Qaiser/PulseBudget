import { useQnxView } from '../../context/useQnxView';
import { cx } from '../../lib/cx';

/** Status chip used in the top bar. Only shows "connected" when the backend verified SSH. */
export function QnxStatusChip({ className }: { className?: string }) {
  const v = useQnxView();
  return (
    <span role="status" aria-live="polite" className={cx('inline-flex h-8 items-center gap-2 rounded-full px-3 text-[13px] font-medium ring-1 ring-inset', v.cls, className)}>
      <QnxDot />
      {v.label}
    </span>
  );
}

export function QnxDot({ className }: { className?: string }) {
  const v = useQnxView();
  return (
    <span className={cx('relative inline-flex size-2', className)} aria-hidden>
      {v.level === 'connected' && <span className={cx('absolute inset-0 rounded-full animate-pulse-dot', v.dot)} />}
      <span className={cx('relative inline-flex size-2 rounded-full', v.dot)} />
    </span>
  );
}
