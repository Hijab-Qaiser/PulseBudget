// Central motion tokens. Every animation uses these so timing feels consistent;
// MotionConfig (reducedMotion="user") and the CSS reduced-motion rule turn
// transforms off for people who ask for less motion.

export const EASE_OUT = [0.22, 1, 0.36, 1] as const;
export const EASE_IN = [0.55, 0, 0.75, 0.25] as const;

export const DURATION = {
  fast: 0.16,
  page: 0.22,
  card: 0.36,
  counter: 0.9,
  chart: 0.8,
} as const;

/** Physical springs: `settle` for large surfaces, `snap` for small controls. */
export const SPRING = {
  settle: { type: 'spring', stiffness: 150, damping: 22, mass: 0.9 },
  snap: { type: 'spring', stiffness: 520, damping: 36 },
  soft: { type: 'spring', stiffness: 220, damping: 26 },
} as const;

/** Stagger step between sibling panels (seconds). */
export const STAGGER = 0.05;

/** Delay for the n-th panel, capped so late panels are not held back. */
export const stagger = (index: number) => Math.min(index * STAGGER, 0.4);

/** Route order drives the flip direction (forward = rotate in from the right). */
export const ROUTE_ORDER = ['/', '/lab', '/analytics', '/vault'] as const;
export const routeIndex = (path: string) => Math.max(0, ROUTE_ORDER.indexOf(path as (typeof ROUTE_ORDER)[number]));

export type StageMode = 'flip' | 'slide' | 'fade';

/**
 * Screen transitions. `flip`: the outgoing screen recedes and turns away on the
 * Y axis while the incoming one swings in from the travel direction and settles
 * on a spring (~450 ms). `slide` is the phone version; `fade` is reduced motion.
 */
export const stageVariants = {
  enter: ({ dir, mode }: { dir: number; mode: StageMode }) =>
    mode === 'flip' ? { opacity: 0, x: `${dir * 9}%`, rotateY: dir * -22, scale: 0.9, z: -120 }
      : mode === 'slide' ? { opacity: 0, x: dir * 28 }
      : { opacity: 0 },
  center: ({ mode }: { dir: number; mode: StageMode }) => ({
    opacity: 1, x: 0, rotateY: 0, scale: 1, z: 0,
    transition: mode === 'flip'
      ? { ...SPRING.settle, opacity: { duration: 0.22, ease: EASE_OUT } }
      : { duration: mode === 'slide' ? 0.24 : 0.16, ease: EASE_OUT },
  }),
  exit: ({ dir, mode }: { dir: number; mode: StageMode }) =>
    mode === 'flip'
      ? { opacity: 0, x: `${dir * -7}%`, rotateY: dir * 18, scale: 0.88, z: -160, transition: { duration: 0.34, ease: EASE_IN } }
      : mode === 'slide'
        ? { opacity: 0, x: dir * -20, transition: { duration: 0.18, ease: EASE_IN } }
        : { opacity: 0, transition: { duration: 0.12 } },
};

export const listItem = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -4 },
  transition: { duration: DURATION.fast, ease: EASE_OUT },
};
