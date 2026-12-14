// Tone tokens shared by cards, tiles and icons. Colour marks meaning (a metric
// family or a state); it is never decoration on its own.

export type Tone = 'rose' | 'coral' | 'mint' | 'sky' | 'lavender' | 'gold' | 'plain';

/** Card/tile surfaces. Tinted surfaces are reserved for notices and the hero. */
export const TONE_BG: Record<Tone, string> = {
  rose: 'bg-rose-50',
  coral: 'bg-coral-50',
  mint: 'bg-mint-50',
  sky: 'bg-sky-50',
  lavender: 'bg-lavender-50',
  gold: 'bg-gold-50',
  plain: 'bg-card',
};

/** Small icon chip: pastel tint with the deep text variant. */
export const TONE_ICON: Record<Tone, string> = {
  rose: 'bg-rose-50 text-rose-700',
  coral: 'bg-coral-50 text-coral-700',
  mint: 'bg-mint-50 text-mint-700',
  sky: 'bg-sky-50 text-sky-700',
  lavender: 'bg-lavender-50 text-lavender-700',
  gold: 'bg-gold-50 text-gold-800',
  plain: 'bg-cream text-plum/70',
};

/** Glyph-only accent (no background). */
export const TONE_TEXT: Record<Tone, string> = {
  rose: 'text-rose-700',
  coral: 'text-coral-700',
  mint: 'text-mint-700',
  sky: 'text-sky-700',
  lavender: 'text-lavender-700',
  gold: 'text-gold-800',
  plain: 'text-muted',
};

/** Solid accent dot / bar. */
export const TONE_SOLID: Record<Tone, string> = {
  rose: 'bg-rose',
  coral: 'bg-coral',
  mint: 'bg-mint',
  sky: 'bg-sky',
  lavender: 'bg-lavender',
  gold: 'bg-gold',
  plain: 'bg-muted',
};
