import '@testing-library/jest-dom/vitest';
import { afterEach, vi } from 'vitest';
import { cleanup, configure } from '@testing-library/react';

afterEach(() => cleanup());

// The first render of each page imports its whole module graph. On a loaded
// machine (scripts/run-tests.ps1 runs typecheck and lint first) that can take
// longer than testing-library's 1 s default, so findBy*/waitFor time out
// although the assertion would pass. Allow 5 s; a real failure still fails.
configure({ asyncUtilTimeout: 5000 });

// jsdom lacks these browser APIs used by Recharts/Framer Motion.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal('ResizeObserver', ResizeObserverStub);
// Tests assert final values, so report prefers-reduced-motion: counters and
// charts then render their end state immediately.
if (!window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({ matches: query.includes('reduced-motion'), media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }) as unknown as MediaQueryList;
}
Element.prototype.scrollIntoView = Element.prototype.scrollIntoView ?? function () {};
