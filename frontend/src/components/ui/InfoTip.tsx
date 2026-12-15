import { useId, useRef, useState, type ReactNode } from 'react';
import { Info } from 'lucide-react';
import { cx } from '../../lib/cx';
import { Portal } from './Portal';

/** Accessible tooltip: opens on hover and keyboard focus, closes on Escape. Drawn in a portal so a clipping panel cannot cut it off. */
export function InfoTip({ children, label = 'More information', className, side = 'top' }: {
  children: ReactNode;
  label?: string;
  className?: string;
  side?: 'top' | 'bottom';
}) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const anchor = useRef<HTMLButtonElement>(null);
  const id = useId();
  const open = at !== null;
  const setOpen = (v: boolean) => {
    const r = v ? anchor.current?.getBoundingClientRect() : null;
    setAt(r ? { x: Math.min(Math.max(r.left + r.width / 2, 140), window.innerWidth - 140), y: side === 'top' ? r.top : r.bottom } : null);
  };
  return (
    <span className={cx('relative inline-flex', className)} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        ref={anchor}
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
      {at && (
        <Portal>
          <span
            id={id}
            role="tooltip"
            style={{ left: at.x, top: at.y }}
            className={cx(
              'pointer-events-none fixed z-[200] w-64 -translate-x-1/2 animate-tip rounded-menu bg-strong px-3 py-2 text-left text-[13px] leading-relaxed font-normal text-sheet shadow-pop',
              side === 'top' ? 'mt-[-8px] -translate-y-full' : 'mt-2',
            )}
          >
            {children}
          </span>
        </Portal>
      )}
    </span>
  );
}
