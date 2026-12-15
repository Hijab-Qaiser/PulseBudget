// Light and dark. The choice is stored and applied before first paint by the
// inline script in index.html; switching plays the Reveal.

import { reduce } from './kit';

export type Theme = 'light' | 'dark';
const KEY = 'pb-theme';

export const currentTheme = (): Theme => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');

const settle = (root: HTMLElement) => requestAnimationFrame(() => requestAnimationFrame(() => { delete root.dataset.themeSwitch; }));

/** Switch theme; the new look opens in a circle from `origin` (the control pressed). */
export function setTheme(next: Theme, origin?: Element | null): void {
  const root = document.documentElement;
  const apply = () => {
    root.dataset.theme = next;
    try { localStorage.setItem(KEY, next); } catch { /* storage may be unavailable */ }
  };
  root.dataset.themeSwitch = '';
  if (reduce.matches || typeof document.startViewTransition !== 'function') {
    apply();
    settle(root);
    return;
  }
  const r = origin?.getBoundingClientRect();
  const x = r ? r.left + r.width / 2 : innerWidth / 2;
  const y = r ? r.top + r.height / 2 : innerHeight / 2;
  root.style.setProperty('--rx', `${x}px`);
  root.style.setProperty('--ry', `${y}px`);
  root.style.setProperty('--rr', `${Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))}px`);
  document.startViewTransition(apply).finished.finally(() => settle(root));
}
