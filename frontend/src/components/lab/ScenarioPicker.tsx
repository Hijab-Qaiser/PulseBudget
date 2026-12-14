import { motion, useReducedMotion } from 'framer-motion';
import { Check } from 'lucide-react';
import type { Pattern, Scenario } from '../../api/types';
import { cx } from '../../lib/cx';
import { fmtMs, fmtRate, PATTERN_LABEL } from '../../lib/format';
import { Skeleton, ErrorState } from '../ui/States';
import { Button } from '../ui/Button';

// Pastel accent per backend scenario id. Names, descriptions and parameters
// always come from GET /api/scenarios; colour only tells the tiles apart.
const ACCENT: Record<string, { wash: string; ink: string; ring: string }> = {
  automotive_sensor_bursts: { wash: '#ffd9e1', ink: '#d93a66', ring: 'ring-rose/45' },
  industrial_machine_events: { wash: '#ffeccb', ink: '#9a6a0c', ring: 'ring-gold/50' },
  robotics_control_notifications: { wash: '#d6ecff', ink: '#2a73b3', ring: 'ring-sky/50' },
  periodic_timer_notifications: { wash: '#cff3ea', ink: '#18806f', ring: 'ring-mint/50' },
  high_load_ramp: { wash: '#ffe0d2', ink: '#c4532d', ring: 'ring-coral/50' },
  private_pool_isolation: { wash: '#e5dfff', ink: '#5d48cc', ring: 'ring-lavender/55' },
};
const NEUTRAL = { wash: '#efe9e4', ink: '#6f6880', ring: 'ring-plum/20' };

/** Shape of the configured load over time (from the preset's own pattern, not a measurement). */
function PatternGlyph({ pattern, color }: { pattern: Pattern; color: string }) {
  const d = pattern === 'burst'
    ? 'M2 26 H8 V8 H14 V26 H22 V8 H28 V26 H36 V8 H42 V26 H50'
    : pattern === 'ramp'
      ? 'M2 26 L50 6'
      : 'M2 14 H50';
  return (
    <svg viewBox="0 0 52 32" className="h-6 w-10" fill="none" aria-hidden>
      <path d="M2 29 H50" stroke={color} strokeOpacity="0.18" strokeWidth="1.5" />
      <path d={d} stroke={color} strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function ScenarioPicker({ scenarios, loading, error, selectedId, modified, disabled, onSelect, onRetry }: {
  scenarios: Scenario[];
  loading: boolean;
  error: unknown;
  selectedId: string | null;
  modified: boolean;
  disabled?: boolean;
  onSelect: (s: Scenario) => void;
  onRetry: () => void;
}) {
  const reduce = useReducedMotion();
  if (loading) {
    return (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-[118px] rounded-[1.25rem]" />)}
      </div>
    );
  }
  if (error) return <ErrorState error={error} title="Scenario presets unavailable" action={<Button size="sm" onClick={onRetry}>Retry</Button>} />;

  return (
    <div role="radiogroup" aria-label="Scenario presets" className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3">
      {scenarios.map((s, i) => {
        const a = ACCENT[s.id] ?? NEUTRAL;
        const active = s.id === selectedId;
        const c = s.config;
        return (
          <motion.button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => onSelect(s)}
            initial={reduce ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            whileHover={disabled || reduce ? undefined : { y: -3 }}
            whileTap={disabled || reduce ? undefined : { scale: 0.975 }}
            transition={{ type: 'spring', stiffness: 420, damping: 30, delay: reduce ? 0 : Math.min(i * 0.035, 0.25) }}
            title={`${s.description}\n\n${s.workload_notes}`}
            style={{ backgroundImage: `radial-gradient(120% 90% at 0% 0%, ${a.wash} 0%, transparent 62%)` }}
            className={cx(
              'group relative flex min-h-[118px] flex-col overflow-hidden rounded-[1.25rem] bg-white/72 p-4 text-left backdrop-blur-md transition-shadow duration-200 disabled:cursor-not-allowed disabled:opacity-60',
              'shadow-[inset_0_1px_0_#fff,0_1px_2px_rgb(55_36_92/0.05)]',
              active
                ? cx('ring-2 shadow-[inset_0_1px_0_#fff,0_18px_36px_-20px_rgb(55_36_92/0.45)]', a.ring)
                : 'ring-1 ring-plum/[0.07] hover:shadow-[inset_0_1px_0_#fff,0_16px_30px_-22px_rgb(55_36_92/0.4)]',
            )}
          >
            <span className="flex items-start justify-between gap-2">
              <span className="font-mono text-[11px] font-medium" style={{ color: a.ink }}>{String(i + 1).padStart(2, '0')}</span>
              {active ? (
                <span className="flex h-6 items-center gap-1.5">
                  {modified && <span className="text-[11px] font-semibold" style={{ color: a.ink }}>edited</span>}
                  <motion.span
                    initial={reduce ? false : { scale: 0.4, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    className="grid size-5 place-items-center rounded-full text-white"
                    style={{ background: a.ink }}
                    aria-hidden
                  >
                    <Check className="size-3" strokeWidth={3.2} />
                  </motion.span>
                </span>
              ) : (
                <PatternGlyph pattern={c.pattern} color={a.ink} />
              )}
            </span>
            <span className="mt-2 block text-[14.5px] leading-[1.25] font-semibold tracking-[-0.015em] text-plum">{s.name}</span>
            <span className="mt-1 line-clamp-2 text-[12.5px] leading-snug text-muted">{s.description}</span>
            <span className="mt-auto pt-2.5 font-mono text-[11.5px] text-plum/75">
              {PATTERN_LABEL[c.pattern]} · {c.pattern === 'ramp' ? `${fmtRate(c.ramp_start_rate)}→${fmtRate(c.rate)}` : fmtRate(c.rate)} · {fmtMs(c.duration_ms)}
            </span>
          </motion.button>
        );
      })}
    </div>
  );
}
