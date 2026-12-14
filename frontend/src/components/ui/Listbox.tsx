import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Check, ChevronDown } from 'lucide-react';
import { cx } from '../../lib/cx';

export interface ListOption<T extends string> {
  value: T;
  label: string;
  /** Optional group heading; consecutive options with the same group are listed under it. */
  group?: string;
  hint?: string;
}

/**
 * Select-only combobox (WAI-ARIA 1.2 pattern) on glass. Arrow keys, Home/End,
 * type-ahead, Enter/Space to choose; Escape closes only the list (captured
 * before any surrounding dialog sees it).
 */
export function Listbox<T extends string>({ label, value, onChange, options, icon, active, disabled, className, buttonClassName, hideLabel }: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: ListOption<T>[];
  icon?: ReactNode;
  /** Highlight the control (e.g. a filter differs from its default). */
  active?: boolean;
  disabled?: boolean;
  className?: string;
  buttonClassName?: string;
  hideLabel?: boolean;
}) {
  const id = useId();
  const reduce = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const selectedIndex = Math.max(0, options.findIndex((o) => o.value === value));
  const current = options[selectedIndex];

  const show = (at = selectedIndex) => { setCursor(at); setOpen(true); };
  const choose = (i: number) => {
    const o = options[i];
    if (o) onChange(o.value);
    setOpen(false);
    button.current?.focus();
  };

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      e.preventDefault();
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('mousedown', onDoc);
    window.addEventListener('keydown', onEsc, true);
    return () => { document.removeEventListener('mousedown', onDoc); window.removeEventListener('keydown', onEsc, true); };
  }, [open]);

  useEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>(`[data-index="${cursor}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, cursor]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const last = options.length - 1;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (!open) show(); else setCursor((c) => Math.min(last, c + 1));
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (!open) show(); else setCursor((c) => Math.max(0, c - 1));
        break;
      case 'Home':
        if (open) { e.preventDefault(); setCursor(0); }
        break;
      case 'End':
        if (open) { e.preventDefault(); setCursor(last); }
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        if (open) choose(cursor); else show();
        break;
      case 'Tab':
        if (open) setOpen(false);
        break;
      default:
        if (e.key.length === 1 && /\S/.test(e.key)) {
          const now = Date.now();
          typed.current = { text: (now - typed.current.at < 600 ? typed.current.text : '') + e.key.toLowerCase(), at: now };
          const hit = options.findIndex((o) => o.label.toLowerCase().startsWith(typed.current.text));
          if (hit >= 0) { if (open) setCursor(hit); else onChange(options[hit].value); }
        }
    }
  };

  return (
    <div ref={root} className={cx('relative text-[12px] font-medium text-muted', className)}>
      <span id={`${id}-label`} className={cx('flex items-center gap-1', hideLabel && 'sr-only')}>{icon}{label}</span>
      <button
        ref={button}
        type="button"
        role="combobox"
        aria-labelledby={`${id}-label`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-activedescendant={open ? `${id}-opt-${cursor}` : undefined}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
        className={cx(
          'press mt-1 flex h-9 w-full items-center justify-between gap-2 rounded-full bg-white/75 pr-2.5 pl-3.5 text-left text-[13px] font-medium text-plum ring-1 backdrop-blur-md transition-shadow',
          'shadow-[inset_0_1px_0_#fff,0_1px_2px_rgb(55_36_92/0.05)] focus-visible:ring-2 focus-visible:ring-rose/35 focus-visible:outline-none disabled:opacity-60',
          active ? 'ring-rose/35' : 'ring-plum/[0.09] hover:ring-plum/20',
          buttonClassName,
        )}
      >
        <span className="truncate">{current?.label}</span>
        <ChevronDown className={cx('size-4 shrink-0 text-subtle transition-transform duration-200', open && 'rotate-180')} aria-hidden />
      </button>
      <AnimatePresence>
        {open && (
          <motion.ul
            ref={list}
            id={`${id}-list`}
            role="listbox"
            aria-labelledby={`${id}-label`}
            initial={reduce ? false : { opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? undefined : { opacity: 0, y: -4, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 520, damping: 34 }}
            className="scroll-thin absolute left-0 z-50 mt-2 max-h-72 min-w-full origin-top overflow-y-auto rounded-2xl bg-white/90 p-1.5 shadow-pop ring-1 ring-plum/[0.08] backdrop-blur-xl"
          >
            {options.map((o, i) => {
              const heading = o.group && o.group !== options[i - 1]?.group;
              const selected = i === selectedIndex;
              return (
                <li key={o.value} role="none">
                  {heading && <p role="presentation" className="px-3 pt-2 pb-1 text-[11px] font-semibold text-subtle">{o.group}</p>}
                  <div
                    id={`${id}-opt-${i}`}
                    data-index={i}
                    role="option"
                    aria-selected={selected}
                    onMouseEnter={() => setCursor(i)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(i)}
                    className={cx(
                      'flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-[13px] whitespace-nowrap text-plum transition-colors',
                      i === cursor && 'bg-plum/[0.05]',
                      selected && 'font-semibold',
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{o.label}</span>
                      {o.hint && <span className="block text-[11.5px] font-normal text-muted">{o.hint}</span>}
                    </span>
                    {selected && <Check className="size-3.5 shrink-0 text-rose-700" strokeWidth={2.6} aria-hidden />}
                  </div>
                </li>
              );
            })}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}
