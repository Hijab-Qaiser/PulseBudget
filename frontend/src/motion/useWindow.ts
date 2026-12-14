import { useState, type RefObject } from 'react';
import { pressedRect } from '../lib/overlayStack';
import { usePresence } from './presence';
import { windowClose, windowOpen, type WindowParts } from './moves';

const parts = (backdrop: HTMLElement): WindowParts | null => {
  const win = backdrop.querySelector<HTMLElement>('[data-window]');
  if (!win) return null;
  return { backdrop, win, head: [...win.querySelectorAll('[data-window-head]')], body: [...win.querySelectorAll('[data-window-body]')] };
};

/**
 * Window pull: detail opens in a window over the softened page. The window
 * grows out of the element that was pressed and returns to it on close; with
 * no source it is simply there. Returns what the backdrop element needs.
 */
export function useWindow(open: boolean): { mounted: boolean; ref: RefObject<HTMLDivElement | null> } {
  // Where the window came from, noted on the render that opens it.
  const [source, setSource] = useState<DOMRect | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setSource(pressedRect());
  }
  return usePresence<HTMLDivElement>(
    open,
    (el) => { const p = parts(el); if (p) windowOpen(p, source); },
    (el) => { const p = parts(el); return p ? windowClose(p, source) : Promise.resolve(); },
  );
}
