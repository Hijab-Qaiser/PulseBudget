import { useId, useRef, type ReactNode } from 'react';
import { Button } from './Button';
import { Portal } from './Portal';
import { useOverlay } from '../../lib/overlayStack';
import { useWindow } from '../../motion/useWindow';
import { WindowFrame } from './Overlay';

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

/**
 * Modal confirmation: focus moves to the safe choice, Tab is trapped, Escape
 * closes. It opens out of the button that asked, so the risky button never
 * lands under a second click.
 */
export function ConfirmDialog({ open, title, children, confirmLabel, cancelLabel = 'Keep going', tone = 'danger', busy, onConfirm, onClose }: ConfirmDialogProps) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const cancelBtn = useRef<HTMLButtonElement>(null);
  const { mounted, ref } = useWindow(open);
  useOverlay(open, panel, onClose, cancelBtn);
  if (!mounted) return null;
  return (
    <Portal>
      <WindowFrame innerRef={ref} onClose={onClose} className="z-[110]">
        <div
          ref={panel}
          data-window
          role="alertdialog"
          aria-modal="true"
          aria-labelledby={titleId}
          className="w-full max-w-md rounded-window border border-line bg-sheet p-5 shadow-pop"
        >
          <div data-window-body>
            <h2 id={titleId} className="text-[16px] leading-6 font-semibold text-strong">{title}</h2>
            <div className="mt-1.5 text-[14px] leading-relaxed text-muted">{children}</div>
          </div>
          <div data-window-body className="mt-5 flex justify-end gap-2">
            <Button ref={cancelBtn} variant="ghost" onClick={onClose}>{cancelLabel}</Button>
            <Button variant={tone === 'danger' ? 'danger' : 'primary'} loading={busy} onClick={onConfirm}>
              {confirmLabel}
            </Button>
          </div>
        </div>
      </WindowFrame>
    </Portal>
  );
}
