import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { cx } from '../../lib/cx';
import { usePresence } from '../../motion/presence';
import { foldClose, foldOpen } from '../../motion/moves';

export interface ListOption<T extends string> {
  value: T;
  label: string;
  /** Optional group heading; consecutive options with the same group are listed under it. */
  group?: string;
  hint?: string;
}

/**
 * Select-only combobox (WAI-ARIA 1.2 pattern). The list folds open from the control it hangs from. Arrow keys, Home/End,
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
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const { mounted, ref: list } = usePresence<HTMLUListElement>(open, (el) => foldOpen(el), (el) => foldClose(el));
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
  }, [open, cursor, list]);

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
    <div ref={root} className={cx('relative text-[13px] text-muted', className)}>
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
          !hideLabel && 'mt-1',
          'flex h-[33px] w-full items-center justify-between gap-2 rounded-ctl border pr-2 pl-3 text-left text-[14px] text-strong transition-colors hover:bg-hover disabled:opacity-60',
          active ? 'border-strong' : 'border-line-strong',
          buttonClassName,
        )}
      >
        <span className="truncate">{current?.label}</span>
        <ChevronDown className="size-4 shrink-0 text-quiet" strokeWidth={1.75} aria-hidden />
      </button>
      {mounted && (
          <ul
            ref={list}
            id={`${id}-list`}
            role="listbox"
            aria-labelledby={`${id}-label`}
            className="scroll-thin absolute left-0 z-50 mt-1.5 max-h-72 min-w-full overflow-y-auto rounded-menu border border-line bg-sheet p-1 shadow-pop"
          >
            {options.map((o, i) => {
              const heading = o.group && o.group !== options[i - 1]?.group;
              const selected = i === selectedIndex;
              return (
                <li key={o.value} role="none">
                  {heading && <p role="presentation" data-fold-row className="px-2.5 pt-2 pb-1 text-[13px] text-quiet">{o.group}</p>}
                  <div
                    id={`${id}-opt-${i}`}
                    data-index={i}
                    role="option"
                    data-fold-row
                    aria-selected={selected}
                    onMouseEnter={() => setCursor(i)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(i)}
                    className={cx(
                      'flex cursor-pointer items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-[14px] whitespace-nowrap transition-colors',
                      i === cursor && 'bg-hover',
                      selected ? 'font-medium text-strong' : 'text-ink',
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{o.label}</span>
                      {o.hint && <span className="block text-[13px] font-normal text-muted">{o.hint}</span>}
                    </span>
                    {selected && <Check className="size-3.5 shrink-0 text-strong" strokeWidth={2} aria-hidden />}
                  </div>
                </li>
              );
            })}
          </ul>
      )}
    </div>
  );
}
