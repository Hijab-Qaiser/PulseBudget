import { useCallback, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { useMotionValue, useReducedMotion, useSpring, type MotionValue } from 'framer-motion';

/** True when the primary pointer can hover precisely (no tilt on touch screens). */
const finePointer = () => typeof window !== 'undefined' && !!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;

export interface Tilt {
  ref: React.RefObject<HTMLElement | null>;
  style: { rotateX: MotionValue<number>; rotateY: MotionValue<number>; transformPerspective: number };
  onPointerMove: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerLeave: () => void;
}

/**
 * Subtle pointer-responsive tilt plus a moving glass highlight (--mx/--my).
 * Use only on non-data panels; disabled for touch and reduced motion.
 */
export function useTilt(max = 4): Tilt {
  const ref = useRef<HTMLElement | null>(null);
  const reduce = useReducedMotion();
  const rx = useMotionValue(0);
  const ry = useMotionValue(0);
  const spring = { stiffness: 180, damping: 18, mass: 0.6 };
  const rotateX = useSpring(rx, spring);
  const rotateY = useSpring(ry, spring);

  const onPointerMove = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    el.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
    el.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
    el.style.setProperty('--sheen', '1');
    if (reduce || !finePointer() || max === 0) return;
    ry.set((px - 0.5) * 2 * max);
    rx.set(-(py - 0.5) * 2 * max);
  }, [max, reduce, rx, ry]);

  const onPointerLeave = useCallback(() => {
    rx.set(0);
    ry.set(0);
    ref.current?.style.setProperty('--sheen', '0.6');
  }, [rx, ry]);

  return { ref, style: { rotateX, rotateY, transformPerspective: 1200 }, onPointerMove, onPointerLeave };
}
