import { cx } from '../../lib/cx';

export type GlyphName = 'overview' | 'lab' | 'analytics' | 'vault';

/**
 * Custom two-tone navigation glyphs drawn for PulseBudget: a soft filled
 * shape behind a precise stroke. Active glyphs pick up the brand gradient.
 */
export function NavGlyph({ name, active, className }: { name: GlyphName; active?: boolean; className?: string }) {
  const id = `ng-${name}`;
  const stroke = active ? `url(#${id})` : 'currentColor';
  const fill = active ? 'rgb(243 79 124 / 0.16)' : 'rgb(32 26 53 / 0.06)';
  return (
    <span className={cx('grid size-9 shrink-0 place-items-center rounded-xl transition-colors', active ? 'bg-white shadow-[0_2px_8px_-3px_rgb(243_79_124/0.45)]' : 'group-hover:bg-white/60', className)} aria-hidden>
      <svg viewBox="0 0 24 24" className="size-[19px]" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ff817c" />
            <stop offset="0.55" stopColor="#f34f7c" />
            <stop offset="1" stopColor="#7a5ce6" />
          </linearGradient>
        </defs>
        {name === 'overview' && (
          <>
            <rect x="3" y="3" width="8" height="10" rx="2.5" fill={fill} stroke={stroke} />
            <rect x="13" y="3" width="8" height="6" rx="2.5" stroke={stroke} />
            <rect x="13" y="11" width="8" height="10" rx="2.5" fill={fill} stroke={stroke} />
            <rect x="3" y="15" width="8" height="6" rx="2.5" stroke={stroke} />
          </>
        )}
        {name === 'lab' && (
          <>
            <path d="M9 3h6M10 3v6.2L4.8 18a2 2 0 0 0 1.7 3h11a2 2 0 0 0 1.7-3L14 9.2V3" stroke={stroke} />
            <path d="M7.2 15h9.6l1.4 3a1 1 0 0 1-.9 1.4H6.7a1 1 0 0 1-.9-1.4z" fill={fill} />
            <path d="M8 15.5h2l1-2 1.4 3.5 1-1.5H16" stroke={stroke} strokeWidth="1.5" />
          </>
        )}
        {name === 'analytics' && (
          <>
            <path d="M3 21h18" stroke={stroke} />
            <rect x="4.5" y="12" width="3.5" height="6.5" rx="1.2" fill={fill} stroke={stroke} />
            <rect x="10.25" y="7" width="3.5" height="11.5" rx="1.2" fill={fill} stroke={stroke} />
            <rect x="16" y="3.5" width="3.5" height="15" rx="1.2" fill={fill} stroke={stroke} />
          </>
        )}
        {name === 'vault' && (
          <>
            <rect x="3" y="4" width="18" height="16" rx="3" fill={fill} stroke={stroke} />
            <circle cx="12" cy="12" r="3.2" stroke={stroke} />
            <path d="M12 8.8V7M12 17v-1.8M15.2 12H17M7 12h1.8" stroke={stroke} />
          </>
        )}
      </svg>
    </span>
  );
}
