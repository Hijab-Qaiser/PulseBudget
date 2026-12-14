import { useLayoutEffect, useRef } from 'react';
import { DASH, figureFormat, type FigureKind } from '../../lib/format';
import { MK } from '../../motion/kit';
import { still } from '../../motion/presence';
import { cx } from '../../lib/cx';

interface AnimatedFigureProps {
  /** The measured value; null renders an em dash. */
  value: number | null | undefined;
  kind: FigureKind;
  /** @deprecated Figures no longer count up from zero; they appear at their value and roll on change. */
  countUp?: boolean;
  className?: string;
  unitClassName?: string;
}

/**
 * Roll: when the text changes only the digits that changed turn, from the
 * right, on a drum. The old digit goes over the top as the new one comes from
 * below (the other way for a number going down). Signs, separators and units
 * keep their places.
 */
function RollText({ text, value }: { text: string; value: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const prev = useRef({ text, value });
  useLayoutEffect(() => {
    const el = ref.current;
    const old = prev.current.text;
    const down = value < prev.current.value;
    prev.current = { text, value };
    if (!el || old === text || still()) return;
    const slots = el.children;
    const dir = down ? -1 : 1;
    for (let i = 0; i < slots.length; i++) {
      const place = slots.length - 1 - i;
      const now = text[i];
      const was = old[old.length - 1 - place];
      if (was === now || !/\d/.test(now) || place >= 12) continue;
      const slot = slots[i] as HTMLElement;
      const inner = slot.firstElementChild;
      const timing = { duration: 440, delay: place * 45, easing: MK.out } as const;
      inner?.animate([{ transform: `translateY(${dir * 100}%)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { ...timing, fill: 'backwards' });
      if (was !== undefined && /\d/.test(was)) {
        const ghost = document.createElement('span');
        ghost.className = 'roll-ghost';
        ghost.textContent = was;
        slot.appendChild(ghost);
        const gone = () => ghost.remove();
        ghost.animate([{ transform: 'none', opacity: 1 }, { transform: `translateY(${dir * -100}%)`, opacity: 0 }], { ...timing, fill: 'both' }).finished.then(gone, gone);
      }
    }
  }, [text, value]);
  const chars = [...text];
  return (
    <span aria-hidden ref={ref}>
      {chars.map((c, i) => (
        <span key={chars.length - i} className="roll-slot"><span>{c}</span></span>
      ))}
    </span>
  );
}

/**
 * Tabular figure with its unit set smaller and quieter. The number rolls to a
 * new value; assistive technology always receives the exact value (the moving
 * text is hidden from it).
 */
export function AnimatedFigure({ value, kind, className, unitClassName }: AnimatedFigureProps) {
  const valid = typeof value === 'number' && Number.isFinite(value);
  if (!valid) return <span className={cx('tabular', className)}>{DASH}</span>;
  const fmt = figureFormat(kind, value as number);
  const exact = fmt.num(value as number);
  return (
    <span className={cx('tabular', className)}>
      <span className="sr-only">{exact}{fmt.unit ? ` ${fmt.unit}` : ''}</span>
      <RollText text={exact} value={value as number} />
      {fmt.unit && <span aria-hidden className={cx('ml-1 text-[0.62em] font-medium tracking-normal text-muted', unitClassName)}>{fmt.unit}</span>}
    </span>
  );
}
