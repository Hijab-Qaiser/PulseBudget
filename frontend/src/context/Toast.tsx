import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { cx } from '../lib/cx';

type ToastTone = 'success' | 'error' | 'info';
interface ToastItem { id: number; tone: ToastTone; title: string; body?: string }
type Push = (t: Omit<ToastItem, 'id'>) => void;

// Default is a no-op so components work outside the provider (e.g. in tests).
const ToastContext = createContext<Push>(() => {});

export function useToast(): Push {
  return useContext(ToastContext);
}

const ICON = { success: CircleCheck, error: CircleAlert, info: Info };
const ICON_CLS = { success: 'text-mint-700', error: 'text-rose-700', info: 'text-sky-700' };

/** Transient, polite notifications. Errors also stay visible inline where they occurred. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const next = useRef(1);
  const dismiss = useCallback((id: number) => setItems((xs) => xs.filter((x) => x.id !== id)), []);
  const push = useCallback<Push>((t) => {
    const id = next.current++;
    setItems((xs) => [...xs.slice(-2), { ...t, id }]);
    setTimeout(() => dismiss(id), t.tone === 'error' ? 8000 : 4500);
  }, [dismiss]);
  const value = useMemo(() => push, [push]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-3 bottom-24 z-[150] flex flex-col items-center gap-2 sm:inset-x-auto sm:right-6 sm:bottom-6 sm:items-end"
      >
        <AnimatePresence initial={false}>
          {items.map((t) => {
            const Icon = ICON[t.tone];
            return (
              <motion.div
                key={t.id}
                layout
                initial={{ opacity: 0, y: 8, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4 }}
                transition={{ duration: 0.18 }}
                role={t.tone === 'error' ? 'alert' : 'status'}
                className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border border-line bg-card px-4 py-3 shadow-pop"
              >
                <Icon className={cx('mt-0.5 size-4 shrink-0', ICON_CLS[t.tone])} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-plum">{t.title}</p>
                  {t.body && <p className="mt-0.5 text-[12.5px] leading-snug text-muted">{t.body}</p>}
                </div>
                <button type="button" onClick={() => dismiss(t.id)} className="-mr-1 rounded-md p-0.5 text-subtle hover:bg-plum/5 hover:text-plum" aria-label="Dismiss notification">
                  <X className="size-3.5" aria-hidden />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}
