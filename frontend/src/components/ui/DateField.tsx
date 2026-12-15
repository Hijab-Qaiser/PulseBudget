import { useEffect, useId, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { cx } from '../../lib/cx';
import { usePresence } from '../../motion/presence';
import { foldClose, foldOpen } from '../../motion/moves';

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const parse = (v: string): { y: number; m: number; d: number } | null => {
  const hit = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  return hit ? { y: Number(hit[1]), m: Number(hit[2]) - 1, d: Number(hit[3]) } : null;
};
const show = (v: string) => {
  const p = parse(v);
  return p ? new Date(p.y, p.m, p.d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
};

/**
 * A date field drawn by us: a button that shows the date, and a month sheet
 * that folds open from it. Value is an ISO date (YYYY-MM-DD) or '' for none.
 * Arrow keys move by day and week, PageUp/PageDown by month, Escape closes
 * only the sheet.
 */
export function DateField({ label, value, onChange, min, max, className }: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  min?: string;
  max?: string;
  className?: string;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => { const n = new Date(); return { y: n.getFullYear(), m: n.getMonth() }; });
  const [cursor, setCursor] = useState('');
  const { mounted, ref: sheet } = usePresence<HTMLDivElement>(open, (el) => foldOpen(el), (el) => foldClose(el));

  const today = (() => { const n = new Date(); return iso(n.getFullYear(), n.getMonth(), n.getDate()); })();
  const allowed = (d: string) => (!min || d >= min) && (!max || d <= max);

  const openSheet = () => {
    const at = parse(value) ?? parse(today)!;
    setView({ y: at.y, m: at.m });
    setCursor(iso(at.y, at.m, at.d));
    setOpen(true);
  };
  const close = (focus = true) => { setOpen(false); if (focus) button.current?.focus(); };
  const pick = (d: string) => { if (allowed(d)) { onChange(d); close(); } };
  const shift = (days: number, months = 0) => {
    const c = parse(cursor) ?? parse(today)!;
    const next = new Date(c.y, c.m + months, c.d + days);
    setCursor(iso(next.getFullYear(), next.getMonth(), next.getDate()));
    setView({ y: next.getFullYear(), m: next.getMonth() });
  };
  const turn = (by: number) => setView((v) => { const d = new Date(v.y, v.m + by, 1); return { y: d.getFullYear(), m: d.getMonth() }; });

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

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openSheet(); }
      return;
    }
    const moves: Record<string, () => void> = {
      ArrowLeft: () => shift(-1), ArrowRight: () => shift(1), ArrowUp: () => shift(-7), ArrowDown: () => shift(7),
      PageUp: () => shift(0, -1), PageDown: () => shift(0, 1), Enter: () => pick(cursor), ' ': () => pick(cursor), Tab: () => setOpen(false),
    };
    const move = moves[e.key];
    if (!move) return;
    if (e.key !== 'Tab') e.preventDefault();
    move();
  };

  // Monday-first grid of the viewed month, padded with blanks.
  const first = (new Date(view.y, view.m, 1).getDay() + 6) % 7;
  const days = new Date(view.y, view.m + 1, 0).getDate();
  const cells: (number | null)[] = [...Array<null>(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const monthName = new Date(view.y, view.m, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const nav = 'grid size-7 place-items-center rounded-ctl text-muted transition-colors hover:bg-hover hover:text-strong';

  return (
    <div ref={root} className={cx('relative', className)}>
      <span id={`${id}-label`} className="sr-only">{label}</span>
      <div className={cx('flex h-[33px] items-center rounded-ctl border transition-colors hover:bg-hover', value ? 'border-strong' : 'border-line-strong')}>
        <button
          ref={button}
          type="button"
          aria-labelledby={`${id}-label ${id}-value`}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => (open ? close() : openSheet())}
          onKeyDown={onKeyDown}
          className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-ctl pr-2 pl-3 text-left text-[14px]"
        >
          <CalendarDays className="size-4 shrink-0 text-muted" strokeWidth={1.75} aria-hidden />
          <span id={`${id}-value`} className={cx('tabular truncate', value ? 'text-strong' : 'text-muted')}>{value ? show(value) : label}</span>
        </button>
        {value && (
          <button type="button" onClick={() => onChange('')} aria-label={`Clear ${label.toLowerCase()} date`} className="mr-1 grid size-6 shrink-0 place-items-center rounded-[5px] text-muted transition-colors hover:text-strong">
            <X className="size-3.5" strokeWidth={1.75} aria-hidden />
          </button>
        )}
      </div>
      {mounted && (
        <div ref={sheet} role="dialog" aria-label={`Choose ${label.toLowerCase()} date`} className="absolute left-0 z-50 mt-1.5 w-[264px] rounded-menu border border-line bg-sheet p-3 shadow-pop">
          <div data-fold-row className="mb-2 flex items-center justify-between">
            <button type="button" tabIndex={-1} onClick={() => turn(-1)} aria-label="Previous month" className={nav}><ChevronLeft className="size-4" strokeWidth={1.75} aria-hidden /></button>
            <p className="text-[14px] font-semibold text-strong" aria-live="polite">{monthName}</p>
            <button type="button" tabIndex={-1} onClick={() => turn(1)} aria-label="Next month" className={nav}><ChevronRight className="size-4" strokeWidth={1.75} aria-hidden /></button>
          </div>
          <div data-fold-row className="grid grid-cols-7 text-center text-[13px] text-muted" aria-hidden>
            {WEEKDAYS.map((d) => <span key={d} className="py-1">{d}</span>)}
          </div>
          <div data-fold-row className="grid grid-cols-7">
            {cells.map((d, i) => {
              if (d === null) return <span key={`b${i}`} />;
              const date = iso(view.y, view.m, d);
              const chosen = date === value;
              return (
                <button
                  key={date}
                  type="button"
                  tabIndex={-1}
                  disabled={!allowed(date)}
                  aria-label={show(date)}
                  aria-pressed={chosen}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(date)}
                  className={cx(
                    'tabular mx-auto grid size-8 place-items-center rounded-ctl text-[13.5px] transition-colors disabled:cursor-not-allowed disabled:text-quiet disabled:opacity-50',
                    chosen ? 'bg-strong font-semibold text-sheet' : 'text-ink hover:bg-hover',
                    !chosen && date === today && 'font-semibold text-accent',
                    !chosen && date === cursor && 'bg-sel',
                  )}
                >
                  {d}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
