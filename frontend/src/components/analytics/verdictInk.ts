import type { Verdict } from '../../api/types';

/** A verdict is a word in an ink; colour never stands alone (a title or a key beside it names it). */
export const VERDICT_INK: Record<Verdict, string> = {
  improvement: 'text-ok',
  regression: 'text-bad',
  unchanged: 'text-muted',
  not_comparable: 'text-warn',
};
