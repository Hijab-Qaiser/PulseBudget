import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { usePresence, still } from '../motion/presence';
import { toastFall, toastRise } from '../motion/moves';
import { cx } from '../lib/cx';

type ToastTone = 'success' | 'error' | 'info';
interface ToastItem { id: number; tone: ToastTone; title: string; body?: string }
type Push = (t: Omit<ToastItem, 'id'>) => void;

// Default is a no-op so components work outside the provider (e.g. in tests).
const ToastContext = createContext<Push>(() => {});

export function useToast(): Push {
  return useContext(ToastContext);
}

const LIFE_MS = 6000;
const parts = (card: HTMLElement) => ({ card, pieces: [...card.querySelectorAll('[data-toast-piece]')] });

/**
 * Transient, polite notifications; errors also stay visible inline where they
 * occurred. One at a time: a new toast rolls the old one out. It stands up
 * from its bottom edge, lives six seconds (drawn as a ruler with a playhead)
 * and the timer stops under the pointer or focus.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [item, setItem] = useState<ToastItem | null>(null);
  const [shown, setShown] = useState<ToastItem | null>(null);
  const next = useRef(1);
  const push = useCallback<Push>((t) => setItem({ ...t, id: next.current++ }), []);
  const dismiss = useCallback((id: number) => setItem((cur) => (cur?.id === id ? null : cur)), []);

  // The card keeps showing the toast it had while it lies back down.
  if (item && item !== shown) setShown(item);
  const { mounted, ref } = usePresence<HTMLDivElement>(!!item, (el) => toastRise(parts(el)), (el) => toastFall(parts(el)));
  const view = item ?? shown;

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-3 bottom-20 z-[150] flex justify-center sm:inset-x-auto sm:right-5 sm:bottom-5 sm:justify-end">
        {mounted && view && <ToastCard key={view.id} innerRef={ref} item={view} onDone={() => dismiss(view.id)} />}
      </div>
    </ToastContext.Provider>
  );
}

function ToastCard({ item, innerRef, onDone }: { item: ToastItem; innerRef: React.RefObject<HTMLDivElement | null>; onDone: () => void }) {
  const head = useRef<HTMLSpanElement>(null);
  const clock = useRef<Animation | null>(null);
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; });

  useEffect(() => {
    const el = head.current;
    if (!el || still()) {
      const t = window.setTimeout(() => done.current(), LIFE_MS);
      return () => window.clearTimeout(t);
    }
    const a = el.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(100%)' }], { duration: LIFE_MS, easing: 'linear', fill: 'forwards' });
    clock.current = a;
    a.finished.then(() => done.current(), () => {});
    return () => a.cancel();
  }, []);

  const hold = () => clock.current?.pause();
  const run = () => { if (clock.current?.playState === 'paused') clock.current.play(); };

  return (
    <div
      ref={innerRef}
      role={item.tone === 'error' ? 'alert' : 'status'}
      onMouseEnter={hold}
      onMouseLeave={run}
      onFocus={hold}
      onBlur={run}
      className="pointer-events-auto w-full max-w-sm overflow-hidden rounded-menu border border-line bg-sheet shadow-pop"
    >
      <div className="flex items-start gap-3 px-3.5 pt-3 pb-2.5">
        <div data-toast-piece className="min-w-0 flex-1">
          <p className={cx('text-[14px] font-semibold', item.tone === 'error' ? 'text-bad' : 'text-strong')}>{item.title}</p>
          {item.body && <p className="mt-0.5 text-[13.5px] leading-snug text-muted">{item.body}</p>}
        </div>
        <button data-toast-piece type="button" onClick={onDone} className="-mr-1 grid size-6 shrink-0 place-items-center rounded-[5px] text-quiet transition-colors hover:bg-hover hover:text-strong" aria-label="Dismiss notification">
          <X className="size-3.5" strokeWidth={1.75} aria-hidden />
        </button>
      </div>
      {/* Time left, drawn as a video editor draws time: a ruler of ticks with a playhead. */}
      <div className="relative mx-3.5 mb-2 h-[5px]" aria-hidden
        style={{ backgroundImage: 'repeating-linear-gradient(90deg, var(--line-strong) 0 1px, transparent 1px 8px)' }}>
        <span ref={head} className="absolute inset-0 block">
          <span className="absolute top-[-2px] left-0 h-[9px] w-[1.5px] rounded-full bg-strong" />
        </span>
      </div>
    </div>
  );
}
