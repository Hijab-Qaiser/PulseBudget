import { useEffect, useId, useRef, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { TriangleExclamationPoint } from 'lucide-react';
import { Button } from './Button';
import { Portal } from './Portal';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

/** Modal confirmation: focus moves into the dialog, Tab is trapped, Escape closes. */
export function ConfirmDialog({ open, title, children, confirmLabel, cancelLabel = 'Keep going', tone = 'danger', busy, onConfirm, onClose }: ConfirmDialogProps) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const cancelBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const previous = document.activeElement as HTMLElement | null;
    cancelBtn.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'Tab' && panel.current) {
        const focusables = panel.current.querySelectorAll<HTMLElement>('button:not([disabled])');
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previous?.focus?.();
    };
  }, [open, onClose]);

  return (
    <Portal>
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[110] grid place-items-center bg-plum/25 p-4 backdrop-blur-[2px]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.div
            ref={panel}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby={titleId}
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97 }}
            transition={{ duration: 0.18 }}
            className="w-full max-w-md rounded-card border border-line bg-card p-6 shadow-pop"
          >
            <div className="flex items-start gap-3">
              <span className={tone === 'danger' ? 'grid size-9 shrink-0 place-items-center rounded-xl bg-rose-50 text-rose-700' : 'grid size-9 shrink-0 place-items-center rounded-xl bg-sky-50 text-sky-700'} aria-hidden>
                <TriangleExclamationPoint className="size-[18px]" />
              </span>
              <div>
                <h2 id={titleId} className="text-[16px] font-semibold text-plum">{title}</h2>
                <div className="mt-1 text-sm leading-relaxed text-muted">{children}</div>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <Button ref={cancelBtn} variant="ghost" onClick={onClose}>{cancelLabel}</Button>
              <Button variant={tone === 'danger' ? 'danger' : 'primary'} loading={busy} onClick={onConfirm}>
                {confirmLabel}
              </Button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
    </Portal>
  );
}
