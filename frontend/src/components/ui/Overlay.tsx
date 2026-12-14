import { useId, useRef, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { X } from 'lucide-react';
import { useFocusTrap } from '../../lib/useFocusTrap';
import { cx } from '../../lib/cx';
import { Portal } from './Portal';

function CloseButton({ onClose, label }: { onClose: () => void; label: string }) {
  return (
    <button type="button" onClick={onClose} aria-label={label} className="grid size-8 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-plum/5 hover:text-plum">
      <X className="size-4" aria-hidden />
    </button>
  );
}

/** Centered modal dialog with focus trap, Escape to close and click-outside. */
export function Dialog({ open, onClose, title, subtitle, children, className }: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useFocusTrap(open, panel, onClose);
  return (
    <Portal>
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[100] grid place-items-center bg-plum/25 p-4 backdrop-blur-[2px]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            initial={{ opacity: 0, scale: 0.97, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: 4 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className={cx('flex max-h-[90vh] w-full max-w-5xl flex-col rounded-card border border-line bg-card shadow-pop outline-none', className)}
          >
            <div className="flex items-start justify-between gap-4 border-b border-line-soft px-6 py-4">
              <div>
                <h2 id={titleId} className="text-[16px] font-semibold text-plum">{title}</h2>
                {subtitle && <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p>}
              </div>
              <CloseButton onClose={onClose} label="Close dialog" />
            </div>
            <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
    </Portal>
  );
}

/** Right-hand side drawer with a slide-and-fade entrance and focus management. */
export function Drawer({ open, onClose, title, subtitle, actions, children, footer }: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useFocusTrap(open, panel, onClose);
  const reduce = useReducedMotion();
  return (
    <Portal>
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[90] bg-[linear-gradient(90deg,rgb(32_26_53/0.10),rgb(32_26_53/0.24))] backdrop-blur-[3px]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
          style={{ perspective: 1600 }}
        >
          {/* Ghost sheet behind the panel: purely visual depth. */}
          <motion.div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 right-0 hidden w-full max-w-[560px] rounded-card bg-white/35 ring-1 ring-white/60 backdrop-blur-md sm:inset-y-7 sm:right-7 sm:block"
            initial={reduce ? false : { x: 80, opacity: 0, scale: 0.94 }}
            animate={{ x: -18, opacity: 1, scale: 0.96 }}
            exit={reduce ? undefined : { x: 60, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 260, damping: 30, delay: 0.04 }}
          />
          <motion.aside
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            initial={reduce ? { opacity: 0 } : { x: 72, opacity: 0, rotateY: -8 }}
            animate={{ x: 0, opacity: 1, rotateY: 0 }}
            exit={reduce ? { opacity: 0 } : { x: 48, opacity: 0, rotateY: -5, transition: { duration: 0.2, ease: [0.4, 0, 1, 1] } }}
            transition={{ type: 'spring', stiffness: 320, damping: 32 }}
            style={{ transformOrigin: '100% 50%' }}
            className="absolute inset-y-0 right-0 flex w-full max-w-[560px] flex-col bg-[linear-gradient(180deg,rgb(255_255_255/0.97),rgb(253_250_247/0.95))] shadow-[0_40px_80px_-30px_rgb(55_36_92/0.45),inset_0_1px_0_#fff] ring-1 ring-plum/[0.08] outline-none backdrop-blur-xl sm:inset-y-3 sm:right-3 sm:rounded-card"
          >
            <div className="flex items-start justify-between gap-4 border-b border-plum/[0.06] px-6 py-5">
              <div className="min-w-0">
                <h2 id={titleId} className="text-[20px] leading-7 font-bold tracking-[-0.025em] text-plum">{title}</h2>
                {subtitle && <div className="mt-1 text-[13px] text-muted">{subtitle}</div>}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {actions}
                <CloseButton onClose={onClose} label="Close details" />
              </div>
            </div>
            <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
            {footer && <div className="border-t border-line-soft px-6 py-4">{footer}</div>}
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
    </Portal>
  );
}
