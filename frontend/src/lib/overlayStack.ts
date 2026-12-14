// One stack owns Escape order and the Tab trap for every overlay. While any
// overlay is open the page behind is inert and softened.

import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface Layer {
  panel: RefObject<HTMLElement | null>;
  close: () => void;
}

const stack: Layer[] = [];
let listening = false;

const shell = () => document.querySelector<HTMLElement>('.app-shell');

function sync() {
  const open = stack.length > 0;
  const el = shell();
  if (el) el.inert = open;
  if (open) document.documentElement.dataset.soft = '';
  else delete document.documentElement.dataset.soft;
}

function onKey(e: KeyboardEvent) {
  const top = stack[stack.length - 1];
  if (!top) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    top.close();
    return;
  }
  const panel = top.panel.current;
  if (e.key !== 'Tab' || !panel) return;
  const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
  if (items.length === 0) return;
  const first = items[0];
  const last = items[items.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

// The element last pressed: a window opens out of it and returns to it.
let pressed: Element | null = null;
if (typeof document !== 'undefined') {
  const note = (e: Event) => {
    // A row (or anything marked data-source) wins over the control inside it.
    const t = e.target instanceof Element ? e.target.closest('[data-source], tr') ?? e.target.closest('button, a, [role="button"]') : null;
    if (t) pressed = t;
  };
  document.addEventListener('pointerdown', note, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') note(e); }, true);
}

/** Where the element last pressed is now, if it is still on the page. */
export function pressedRect(): DOMRect | null {
  if (!pressed || !pressed.isConnected) return null;
  const r = pressed.getBoundingClientRect();
  return r.width && r.height ? r : null;
}

/**
 * While `open`: joins the overlay stack (top-most gets Escape and the Tab
 * trap), moves focus into `panel` (or `initial`) and restores it on close.
 */
export function useOverlay(open: boolean, panel: RefObject<HTMLElement | null>, onClose: () => void, initial?: RefObject<HTMLElement | null>) {
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });

  useEffect(() => {
    if (!open) return undefined;
    const layer: Layer = { panel, close: () => close.current() };
    const previous = document.activeElement as HTMLElement | null;
    stack.push(layer);
    sync();
    if (!listening) {
      document.addEventListener('keydown', onKey);
      listening = true;
    }
    const t = window.setTimeout(() => {
      const target = initial?.current ?? panel.current?.querySelector<HTMLElement>(FOCUSABLE) ?? panel.current;
      target?.focus();
    }, 0);
    return () => {
      window.clearTimeout(t);
      const i = stack.indexOf(layer);
      if (i >= 0) stack.splice(i, 1);
      sync();
      previous?.focus?.();
    };
  }, [open, panel, initial]);
}
