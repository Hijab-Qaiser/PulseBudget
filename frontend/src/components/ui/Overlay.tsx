import { useId, useRef, type ReactNode, type RefObject } from 'react';
import { X } from 'lucide-react';
import { useOverlay } from '../../lib/overlayStack';
import { useWindow } from '../../motion/useWindow';
import { cx } from '../../lib/cx';
import { Portal } from './Portal';

/** Backdrop + centring for a window. Clicking outside the window closes it. */
export function WindowFrame({ innerRef, onClose, children, className }: {
  innerRef: RefObject<HTMLDivElement | null>;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      ref={innerRef}
      className={cx('fixed inset-0 z-[100] grid place-items-center bg-[var(--scrim)] p-3 sm:p-6', className)}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      {children}
    </div>
  );
}

function CloseButton({ onClose, label }: { onClose: () => void; label: string }) {
  return (
    <button type="button" onClick={onClose} aria-label={label} className="grid size-[29px] shrink-0 place-items-center rounded-ctl text-muted transition-colors hover:bg-hover hover:text-strong">
      <X className="size-4" strokeWidth={1.75} aria-hidden />
    </button>
  );
}

interface WindowProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  /** Tools beside the close button. */
  actions?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
  closeLabel?: string;
}

function Window({ open, onClose, title, subtitle, actions, children, footer, className, closeLabel = 'Close' }: WindowProps) {
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const { mounted, ref } = useWindow(open);
  useOverlay(open, panel, onClose);
  if (!mounted) return null;
  return (
    <Portal>
      <WindowFrame innerRef={ref} onClose={onClose}>
        <div
          ref={panel}
          data-window
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          tabIndex={-1}
          className={cx('flex max-h-full w-full flex-col overflow-hidden rounded-window border border-line bg-sheet shadow-pop outline-none', className)}
        >
          <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-3.5">
            <div data-window-head className="min-w-0">
              <h2 id={titleId} className="truncate text-[16px] leading-6 font-semibold text-strong">{title}</h2>
              {subtitle && <div className="mt-0.5 text-[13.5px] text-muted">{subtitle}</div>}
            </div>
            <div data-window-head className="flex shrink-0 items-center gap-1">
              {actions}
              <CloseButton onClose={onClose} label={closeLabel} />
            </div>
          </div>
          <div data-window-body className="scroll-thin min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer && <div data-window-body className="border-t border-line px-5 py-3">{footer}</div>}
        </div>
      </WindowFrame>
    </Portal>
  );
}

/** A wide window (comparisons, anything that needs the width). */
export function Dialog(props: Omit<WindowProps, 'actions' | 'footer' | 'closeLabel'>) {
  return <Window {...props} className={cx('max-w-5xl', props.className)} closeLabel="Close dialog" />;
}

/** A detail window for one item, with tools in its header and an optional footer. */
export function Drawer(props: Omit<WindowProps, 'className' | 'closeLabel'>) {
  return <Window {...props} className="max-w-[640px]" closeLabel="Close details" />;
}
