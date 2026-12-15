import { useLayoutEffect, useRef } from 'react';
import type { Scenario } from '../../api/types';
import { cx } from '../../lib/cx';
import { fmtMs, fmtRate, PATTERN_LABEL } from '../../lib/format';
import { arriveRows } from '../../motion/presence';
import { Skeleton, ErrorState } from '../ui/States';
import { Button } from '../ui/Button';

/**
 * Presets as a plain list: one row each, sharing columns. Names, descriptions
 * and parameters always come from GET /api/scenarios.
 */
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
  const root = useRef<HTMLDivElement>(null);
  const ready = !loading && !error;
  // The rows load after the page has arrived: they settle in one after another.
  useLayoutEffect(() => {
    if (ready) arriveRows(root.current);
  }, [ready]);

  if (loading) {
    return (
      <div className="space-y-1.5">
        {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-[29px]" />)}
      </div>
    );
  }
  if (error) return <ErrorState error={error} title="Scenario presets unavailable" action={<Button size="sm" onClick={onRetry}>Retry</Button>} />;

  return (
    <div ref={root} role="radiogroup" aria-label="Scenario presets" className="-mx-2.5">
      {scenarios.map((s) => {
        const active = s.id === selectedId;
        const c = s.config;
        return (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            data-row
            onClick={() => onSelect(s)}
            title={`${s.description}\n\n${s.workload_notes}`}
            className={cx(
              'grid min-h-[35px] w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 rounded-ctl px-2.5 py-1.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60 sm:grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)_auto]',
              active ? 'bg-sel' : 'enabled:hover:bg-hover',
            )}
          >
            <span className={cx('truncate text-[14px]', active ? 'font-semibold text-strong' : 'font-medium text-ink')}>
              {s.name}
              {active && modified && <span className="ml-2 text-[13px] font-normal text-muted">edited</span>}
            </span>
            <span className="hidden truncate text-[13px] text-muted sm:block">{s.description}</span>
            <span className="tabular text-right text-[13px] whitespace-nowrap text-quiet">
              {PATTERN_LABEL[c.pattern]} · {c.pattern === 'ramp' ? `${fmtRate(c.ramp_start_rate)}→${fmtRate(c.rate)}` : fmtRate(c.rate)} · {fmtMs(c.duration_ms)}
            </span>
          </button>
        );
      })}
    </div>
  );
}
