// Tone of a notice or a reading. Colour marks meaning (a state); it is never
// decoration on its own, and there are only three besides plain.

export type Tone = 'plain' | 'ok' | 'warn' | 'bad';

/** Text ink for a tone. */
export const TONE_TEXT: Record<Tone, string> = {
  plain: 'text-strong',
  ok: 'text-ok',
  warn: 'text-warn',
  bad: 'text-bad',
};

/** Tint behind a notice of that tone. */
export const TONE_BG: Record<Tone, string> = {
  plain: 'bg-neutral-bg',
  ok: 'bg-ok-bg',
  warn: 'bg-warn-bg',
  bad: 'bg-bad-bg',
};
