// The named moves used across PulseBudget, built on the kit. Timings are the
// Ornyx definitions; see the kit for the curves.

import { EASE, MK, mkTo, SPRING } from './kit';

const rowsOf = (sheet: Element) => Array.from(sheet.querySelectorAll('[data-fold-row]'));

/** Fold: a menu swings open on a hinge at the edge it hangs from. */
export function foldOpen(sheet: HTMLElement, edge: 'top' | 'bottom' = 'top'): void {
  const turn = edge === 'top' ? -24 : 24;
  sheet.style.transformOrigin = edge === 'top' ? '50% 0%' : '50% 100%';
  mkTo(sheet, { opacity: '1', transform: 'perspective(900px) rotateX(0deg)' }, { duration: MK.surface, easing: MK.out, fill: 'both' },
    sheet.getAnimations().length ? undefined : { opacity: '0', transform: `perspective(900px) rotateX(${turn}deg)` });
  rowsOf(sheet).forEach((row, i) =>
    row.animate([{ opacity: 0, transform: 'translateY(-3px)', filter: 'blur(1.5px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }],
      { duration: MK.piece, delay: 90 + Math.min(i * 30, 240), easing: MK.settle, fill: 'backwards' }));
}

/** Fold, closing: the rows fade together, then the sheet folds away. */
export function foldClose(sheet: HTMLElement, edge: 'top' | 'bottom' = 'top'): Promise<unknown> {
  const turn = edge === 'top' ? -19.2 : 19.2;
  rowsOf(sheet).forEach((row) => row.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 110, easing: MK.exit, fill: 'forwards' }));
  return mkTo(sheet, { opacity: '0', transform: `perspective(900px) rotateX(${turn}deg)` }, { duration: 240, delay: 40, easing: MK.exit, fill: 'both' }).finished.catch(() => {});
}

export interface WindowParts {
  backdrop: HTMLElement;
  win: HTMLElement;
  /** Title, tools and close: they come down into place last. */
  head: Element[];
  body: Element[];
}

/**
 * Window pull: the window grows out of the element that was pressed. With no
 * source (deep link, reload) the window is simply there.
 */
export function windowOpen({ backdrop, win, head, body }: WindowParts, source: DOMRect | null): void {
  mkTo(backdrop, { opacity: '1' }, { duration: 420, delay: 40, easing: EASE, fill: 'both' }, backdrop.getAnimations().length ? undefined : { opacity: '0' });
  if (!source || !source.width) return;
  const to = win.getBoundingClientRect();
  if (!to.width || !to.height) return;
  const from = `translate(${source.left - to.left}px, ${source.top - to.top}px) scale(${source.width / to.width}, ${source.height / to.height})`;
  win.style.transformOrigin = '0 0';
  win.animate([{ transform: from, borderRadius: '10px' }, { transform: 'none', borderRadius: '12px' }], { duration: 680, delay: 110, easing: SPRING, fill: 'backwards' });
  win.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 130, delay: 110, easing: 'linear', fill: 'backwards' });
  body.forEach((el) => el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, delay: 420, easing: MK.out, fill: 'backwards' }));
  head.forEach((el, i) =>
    el.animate([{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }], { duration: 360, delay: 400 + i * 45, easing: MK.out, fill: 'backwards' }));
}

/** Window pull, closing: contents go first, then the window returns to its source and melts into the page. */
export function windowClose({ backdrop, win, head, body }: WindowParts, source: DOMRect | null): Promise<unknown> {
  [...head, ...body].forEach((el) => el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 100, easing: MK.exit, fill: 'forwards' }));
  const fade = mkTo(backdrop, { opacity: '0' }, { duration: 380, delay: 60, easing: EASE, fill: 'both' });
  const to = win.getBoundingClientRect();
  if (!source || !source.width || !to.width) {
    win.animate([{ opacity: 1 }, { opacity: 0 }], { duration: MK.fade, easing: MK.exit, fill: 'forwards' });
    return fade.finished.catch(() => {});
  }
  const back = `translate(${source.left - to.left}px, ${source.top - to.top}px) scale(${source.width / to.width}, ${source.height / to.height})`;
  win.style.transformOrigin = '0 0';
  const home = win.animate(
    [{ transform: 'none', opacity: 1, offset: 0 }, { opacity: 1, offset: 0.5 }, { opacity: 0, offset: 0.94 }, { transform: back, opacity: 0, offset: 1 }],
    { duration: 440, delay: 80, easing: EASE, fill: 'forwards' });
  return Promise.all([home.finished, fade.finished]).catch(() => {});
}

export interface ToastParts {
  card: HTMLElement;
  /** Text first, then the action. */
  pieces: Element[];
}

/** Toast: it stands up from its bottom edge. */
export function toastRise({ card, pieces }: ToastParts): void {
  card.style.transformOrigin = '50% 100%';
  card.animate(
    [{ transform: 'perspective(700px) rotateX(78deg)', opacity: 0, offset: 0 }, { opacity: 1, offset: 0.3 }, { transform: 'perspective(700px) rotateX(0deg)', opacity: 1, offset: 1 }],
    { duration: 560, easing: MK.out, fill: 'backwards' });
  pieces.forEach((el, i) => el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MK.piece, delay: 180 + i * 50, easing: MK.settle, fill: 'backwards' }));
}

/** Toast, leaving: it lies back down. */
export function toastFall({ card }: ToastParts): Promise<unknown> {
  card.style.transformOrigin = '50% 100%';
  return mkTo(card, { transform: 'perspective(700px) rotateX(84deg)', opacity: '0' }, { duration: 220, easing: MK.exit, fill: 'both' }).finished.catch(() => {});
}
