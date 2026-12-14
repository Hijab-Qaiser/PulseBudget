import { useId, useState, type ReactNode } from 'react';
import { Info } from 'lucide-react';
import { cx } from '../../lib/cx';

/** Accessible tooltip: opens on hover and keyboard focus, closes on Escape. */
export function InfoTip({ children, label = 'More information', className, side = 'top' }: {
  children: ReactNode;
  label?: string;
  className?: string;
  side?: 'top' | 'bottom';
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <span className={cx('relative inline-flex', className)} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        aria-label={label}
        aria-describedby={open ? id : undefined}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
        className="grid size-4 place-items-center rounded-full text-quiet transition-colors hover:text-strong"
      >
        <Info className="size-3.5" strokeWidth={1.75} aria-hidden />
      </button>
      {open && (
        <span
          id={id}
          role="tooltip"
          className={cx(
            'pointer-events-none absolute left-1/2 z-50 w-64 -translate-x-1/2 animate-tip rounded-menu bg-strong px-3 py-2 text-left text-[13px] leading-relaxed font-normal text-sheet shadow-pop',
            side === 'top' ? 'bottom-full mb-2' : 'top-full mt-2',
          )}
        >
          {children}
        </span>
      )}
    </span>
  );
}
