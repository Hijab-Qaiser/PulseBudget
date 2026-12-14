import { useId, useState, type ReactNode } from 'react';
import { Info } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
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
        className="grid size-4 place-items-center rounded-full text-muted/70 transition-colors hover:text-rose"
      >
        <Info className="size-3.5" aria-hidden />
      </button>
      <AnimatePresence>
        {open && (
          <motion.span
            id={id}
            role="tooltip"
            initial={{ opacity: 0, y: side === 'top' ? 4 : -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
            className={cx(
              'pointer-events-none absolute left-1/2 z-50 w-64 -translate-x-1/2 rounded-xl bg-plum px-3 py-2 text-left text-[11.5px] leading-relaxed font-normal text-white shadow-lg',
              side === 'top' ? 'bottom-full mb-2' : 'top-full mt-2',
            )}
          >
            {children}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}
