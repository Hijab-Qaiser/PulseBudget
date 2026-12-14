import { useEffect, useRef } from 'react';
import { animate, useReducedMotion } from 'framer-motion';
import { DASH, figureFormat, type FigureKind } from '../../lib/format';
import { DURATION, EASE_OUT } from '../../lib/motion';
import { cx } from '../../lib/cx';

interface AnimatedFigureProps {
  /** The measured value; null renders an em dash. */
  value: number | null | undefined;
  kind: FigureKind;
  /**
   * Count up from zero on first appearance (finished results only). Live
   * counters pass false so they only move between real successive values.
   */
  countUp?: boolean;
  className?: string;
  unitClassName?: string;
  duration?: number;
}

/**
 * Tabular figure that tweens to the exact value. The unit is fixed from the
 * final value, the last frame is the exact formatted value, and assistive
 * technology always receives the exact value (the moving text is hidden from it).
 */
export function AnimatedFigure({ value, kind, countUp = true, className, unitClassName, duration = DURATION.counter }: AnimatedFigureProps) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef<number | null>(null);
  const valid = typeof value === 'number' && Number.isFinite(value);
  const fmt = valid ? figureFormat(kind, value) : null;

  useEffect(() => {
    const el = ref.current;
    if (!el || !valid || !fmt) { shown.current = null; return undefined; }
    const target = value as number;
    const from = shown.current ?? (countUp ? 0 : target);
    if (reduce || from === target) {
      el.textContent = fmt.num(target);
      shown.current = target;
      return undefined;
    }
    const controls = animate(from, target, {
      duration,
      ease: EASE_OUT,
      onUpdate: (v) => { el.textContent = fmt.num(v); shown.current = v; },
      onComplete: () => { el.textContent = fmt.num(target); shown.current = target; },
    });
    return () => controls.stop();
    // fmt is derived from value/kind; re-running on them is sufficient.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, kind, reduce]);

  if (!valid || !fmt) return <span className={cx('tabular', className)}>{DASH}</span>;
  const exact = fmt.num(value as number);
  const initial = reduce || !countUp ? exact : fmt.num(0);
  return (
    <span className={cx('tabular', className)}>
      <span className="sr-only">{exact}{fmt.unit ? ` ${fmt.unit}` : ''}</span>
      <span aria-hidden ref={ref}>{initial}</span>
      {fmt.unit && <span aria-hidden className={cx('ml-1 text-[0.5em] font-medium tracking-normal text-muted', unitClassName)}>{fmt.unit}</span>}
    </span>
  );
}
