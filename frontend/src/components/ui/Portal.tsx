import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';

/**
 * Renders overlays at the end of <body>. Pages sit inside the 3D transition
 * stage, whose perspective/transform makes it the containing block for
 * `position: fixed`; a portal keeps drawers, dialogs and floating bars
 * pinned to the viewport and above the sidebar.
 */
export function Portal({ children }: { children: ReactNode }) {
  if (typeof document === 'undefined') return null;
  return createPortal(children, document.body);
}
