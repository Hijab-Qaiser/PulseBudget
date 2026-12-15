/* A portable copy of the Ornyx motion kit (ornyx-tech/voice-agent, web/src/motion/kit.ts, copied 2026-12-14). Copy it
   into a project as it is. Inside the Ornyx repo use the repo's own file, not this copy. `flipFrom` treats elements
   with the class `sf-card` as cards whose size eases too: rename that class to suit the project.
   The motion kit, cut from the mockup (design/mockup/mock/overview.src.html, v121). The numbers, curves, keyframes and
   fills below are the mockup's and are compared against it by e2e/motion/kit-signatures.mjs: do not retune them here.
   Every move is a Web Animations call on a real element and starts from where the element is, so it can turn round
   mid-way. Names and signatures match the mockup's so page code ports line for line. */

type Els = Iterable<Element> | ArrayLike<Element>;
const list = (els: Els): HTMLElement[] => Array.from(els as ArrayLike<Element>) as HTMLElement[];

/* v47: reduced motion follows the system unless the user picks Reduced or Full (Settings › Appearance writes data-motion). */
let reduceOS: MediaQueryList | null = null;
export const reduce = {
  get matches(): boolean {
    if (typeof document === "undefined") return false;
    const m = document.documentElement.dataset.motion;
    if (m === "reduce") return true;
    if (m === "full") return false;
    reduceOS ??= matchMedia("(prefers-reduced-motion: reduce)");
    return reduceOS.matches;
  },
};

export const EASE = "cubic-bezier(.22,1,.36,1)";

/* a lightly damped spring (about 1.5% overshoot) for the window being pulled open. On the server (no CSS object) it
   is EASE; the browser evaluates this module again and gets the spring, which is the only place it is used. */
export const SPRING: string = (() => {
  if (typeof CSS === "undefined" || !CSS.supports("animation-timing-function", "linear(0, 1)")) return EASE;
  const z = 0.8, wd = Math.sqrt(1 - z * z), T = 6.9 / z, pts: string[] = [];
  const x = (t: number) => 1 - Math.exp(-z * t) * (Math.cos(wd * t) + (z / wd) * Math.sin(wd * t));
  for (let k = 0; k < 40; k++) pts.push(`${x((k / 40) * T).toFixed(4)} ${((k / 40) * 100).toFixed(1)}%`);
  return `linear(${pts.join(", ")}, 1 100%)`;
})();

/* v78 motion kit: the curves and lengths. */
export const MK = {
  out: "cubic-bezier(.22,1,.36,1)",
  sheet: "cubic-bezier(.45,0,.2,1)",
  layout: "cubic-bezier(.4,0,.2,1)",
  settle: "cubic-bezier(.2,0,0,1)",
  exit: "cubic-bezier(.4,0,1,1)",
  piece: 300,
  surface: 440,
  long: 600,
  fade: 140,
} as const;

export const mkStop = (el: Element) => { for (const a of el.getAnimations()) a.cancel(); };

/** Animate `el` to `to`, starting from where it is now (its computed style), so a move can turn round mid-way. */
export const mkTo = (el: Element, to: Keyframe, opts: KeyframeAnimationOptions, from?: Keyframe): Animation => {
  const cs = getComputedStyle(el) as unknown as Record<string, string>, now: Keyframe = {};
  for (const k in to) now[k] = cs[k];
  mkStop(el);
  return el.animate([{ ...now, ...from }, to], opts);
};

/** The current translateY of an element, read from its computed matrix. */
export const mkY = (el: Element): number => {
  const m = /^matrix(3d)?\(([^)]+)\)$/.exec(getComputedStyle(el).transform);
  if (!m) return 0;
  const v = m[2].split(",").map(Number);
  return (m[1] ? v[13] : v[5]) || 0;
};

export const riseBars = (el: Element, delay: number) =>
  el.querySelectorAll("g.col-g").forEach((g, i) =>
    g.animate([{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }], { duration: 480, delay: delay + i * 12, easing: EASE, fill: "backwards" }));

export const stagger = (els: Els, delay: number, step = 32, cap = 10) =>
  list(els).forEach((el, i) =>
    el.animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 380, delay: delay + Math.min(i, cap) * step, easing: EASE, fill: "backwards" }));

/* v96: whole sections move by the helmet rule. choreo(): the shells (cards) arrive first, then their headings, then their
   rows one after another. */
export const choreo = (shells: Els, heads: Els = [], items: Els = [], d = 0) => {
  if (reduce.matches) return;
  const sh = list(shells), hd = list(heads), it = list(items);
  // v97: quick, so the page never looks like it's waiting: content is on screen within ~150 ms, the order still reads
  sh.forEach((el, i) => el.animate([{ opacity: 0, transform: "translateY(6px) scale(.99)" }, { opacity: 1, transform: "none" }], { duration: 300, delay: d + Math.min(i, 4) * 30, easing: MK.out, fill: "backwards" }));
  const t = d + 40 + Math.min(Math.max(0, sh.length - 1), 4) * 30;
  hd.forEach((el, i) => el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, delay: t + Math.min(i, 6) * 15, easing: MK.settle, fill: "backwards" }));
  it.forEach((el, i) => el.animate([{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { duration: 260, delay: t + 30 + Math.min(i, 12) * 12, easing: MK.out, fill: "backwards" }));
};

/* flipBy(): a re-render that moves things instead of swapping them: what stays glides from where it was (inside a card,
   relative to the card), cards ease to their new size, what's new arrives after.
   In React, `mutate` must commit synchronously: pass `() => flushSync(() => setState(next))`, with rows keyed so the
   same element survives the render. `useFlip` (presence.ts) does the same from a layout effect. */
export const flipBy = (root: ParentNode, sel: string, key: (e: HTMLElement) => string | null | undefined, mutate: () => void): { fresh: HTMLElement[] } => {
  if (reduce.matches) { mutate(); return { fresh: [] }; }
  const was = new Map<string, DOMRect>();
  root.querySelectorAll<HTMLElement>(sel).forEach(e => { const k = key(e), r = e.getBoundingClientRect(); if (k != null && r.width) was.set(k, r); });
  mutate();
  return flipFrom(root, sel, key, was);
};

/** The second half of flipBy, for callers that measured before a React commit. */
export const flipFrom = (root: ParentNode, sel: string, key: (e: HTMLElement) => string | null | undefined, was: Map<string, DOMRect>): { fresh: HTMLElement[] } => {
  const fresh: HTMLElement[] = [], moved = new Map<Element, [number, number]>();
  root.querySelectorAll<HTMLElement>(sel).forEach(e => {
    const k = key(e), b = k != null && was.get(k);
    if (!b) { fresh.push(e); return; }
    const a = e.getBoundingClientRect();
    let dx = b.left - a.left, dy = b.top - a.top;
    moved.set(e, [dx, dy]);
    const up = e.parentElement && e.parentElement.closest(sel), m = up && moved.get(up);
    if (m) { dx -= m[0]; dy -= m[1]; }
    const card = e.classList.contains("sf-card"), grow = card && (Math.abs(b.width - a.width) > 1 || Math.abs(b.height - a.height) > 1);
    if (grow) e.animate([{ width: `${b.width}px`, height: `${b.height}px`, transform: `translate(${dx}px, ${dy}px)` }, { width: `${a.width}px`, height: `${a.height}px`, transform: "none" }], { duration: MK.surface, easing: MK.layout });
    else if (Math.abs(dx) > .5 || Math.abs(dy) > .5) e.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: MK.surface, easing: MK.layout });
  });
  fresh.forEach((e, i) => e.animate([{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { duration: 240, delay: 40 + Math.min(i, 10) * 14, easing: MK.out, fill: "backwards" }));
  return { fresh };
};

/* leave(): what goes, goes first and quickly. */
export const leave = (els: Iterable<Element | null | undefined | false>, dx = 0): Promise<unknown> =>
  reduce.matches ? Promise.resolve() : Promise.all(
    [...els].filter((e): e is Element => !!e).map(e =>
      e.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translate(${dx}px, ${dx ? 0 : 4}px)` }], { duration: 120, easing: MK.exit, fill: "forwards" }).finished.catch(() => {})));

/** True for script-made animations still in flight (not CSS transitions or CSS animations). */
export const ownAnim = (a: Animation) =>
  !(typeof CSSTransition !== "undefined" && a instanceof CSSTransition) && !(typeof CSSAnimation !== "undefined" && a instanceof CSSAnimation) && a.playState !== "finished" && a.playState !== "idle";

/** A finished-promise that never rejects: true when the animation ran to its end, false when it was cancelled. */
export const ended = (a: Animation): Promise<boolean> => a.finished.then(() => true, () => false);
