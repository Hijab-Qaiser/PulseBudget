// React bindings for the motion kit: mount/unmount with an entrance and a
// quick exit, and the arrival of a page by the helmet rule.

import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { choreo, MK, reduce } from './kit';

/** True when moves should be skipped: reduced motion, or no Web Animations (tests). */
export const still = (): boolean => reduce.matches || typeof Element === 'undefined' || typeof Element.prototype.animate !== 'function';

/**
 * Keeps an element mounted while its exit plays. `enter` runs when it opens
 * (also mid-exit, so a change of mind turns round); `exit` resolves when the
 * element may be removed. With reduced motion it mounts and unmounts plainly.
 */
export function usePresence<T extends HTMLElement>(
  open: boolean,
  enter: (el: T) => void,
  exit: (el: T) => Promise<unknown>,
): { mounted: boolean; ref: RefObject<T | null> } {
  const [mounted, setMounted] = useState(open);
  const ref = useRef<T | null>(null);
  const moves = useRef({ enter, exit });
  if (open && !mounted) setMounted(true);
  if (!open && mounted && still()) setMounted(false);

  useLayoutEffect(() => { moves.current = { enter, exit }; });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !mounted || still()) return undefined;
    if (open) {
      moves.current.enter(el);
      return undefined;
    }
    let live = true;
    void moves.current.exit(el).then(() => { if (live) setMounted(false); });
    return () => { live = false; };
  }, [open, mounted]);

  return { mounted, ref };
}

/**
 * A page arrives by the helmet rule: its header row holds still and only comes
 * up in opacity, then the shells ([data-shell]), their headings ([data-head])
 * and their rows ([data-row]) follow in that order.
 */
export function useArrive<T extends HTMLElement>(): RefObject<T | null> {
  const ref = useRef<T | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || still()) return;
    el.querySelectorAll('[data-hold]').forEach((h, i) =>
      h.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, delay: Math.min(i, 3) * 30, easing: MK.out, fill: 'backwards' }));
    choreo(el.querySelectorAll('[data-shell]'), el.querySelectorAll('[data-head]'), el.querySelectorAll('[data-row]'), 40);
  }, []);
  return ref;
}

/** Rows that join after the page arrived (data loaded): they settle in one after another. */
export function arriveRows(root: ParentNode | null, sel = '[data-row]'): void {
  if (!root || still()) return;
  root.querySelectorAll(sel).forEach((el, i) =>
    el.animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: Math.min(i, 12) * 12, easing: MK.out, fill: 'backwards' }));
}
