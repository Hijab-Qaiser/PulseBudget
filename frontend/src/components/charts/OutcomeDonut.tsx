import { useState } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import type { OutcomeBreakdown } from '../../lib/outcomes';
import { fmtInt, fmtPct, safeRatio } from '../../lib/format';
import { still } from '../../motion/presence';
import { CHART_SURFACE } from './chartTheme';
import { ChartTooltipCard } from './ChartTooltip';
import { AnimatedFigure } from '../motion/AnimatedNumber';
import { cx } from '../../lib/cx';

/**
 * Donut of mutually exclusive pulse outcomes; the denominator is attempted
 * pulses, so the slices always sum to 100%. Hovering or focusing a legend row
 * highlights its slice.
 */
export function OutcomeDonut({ breakdown, size = 132, centerLabel = 'attempted' }: { breakdown: OutcomeBreakdown; size?: number; centerLabel?: string }) {
  const animate = !still();
  const [hover, setHover] = useState<string | null>(null);
  const { slices, denominator } = breakdown;
  const data: { key: string; label: string; description: string; count: number; color: string }[] = slices.filter((s) => s.count > 0);
  const plotted = data.length ? data : [{ key: 'none', label: 'No pulses', description: '', count: 1, color: 'var(--line-strong)' }];
  return (
    <div className="@container w-full">
      <div className="flex flex-col items-center gap-3 @md:flex-row @md:gap-4 @md:items-center">
        <div className="relative shrink-0" style={{ width: size, height: size }}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={plotted}
                dataKey="count"
                nameKey="label"
                innerRadius="80%"
                outerRadius="100%"
                paddingAngle={0}
                stroke={CHART_SURFACE}
                strokeWidth={data.length > 1 ? 1.5 : 0}
                startAngle={90}
                endAngle={-270}
                isAnimationActive={animate}
                animationDuration={600}
                animationEasing="ease-out"
                onMouseEnter={(_, i) => setHover(data[i]?.key ?? null)}
                onMouseLeave={() => setHover(null)}
              >
                {plotted.map((d) => (
                  <Cell key={d.key} fill={d.color} fillOpacity={hover && hover !== d.key ? 0.42 : 1} style={{ transition: 'fill-opacity 320ms cubic-bezier(.22,1,.36,1)' }} />
                ))}
              </Pie>
              {data.length > 0 && (
                <Tooltip
                  content={({ active, payload }) => {
                    const s = active ? (payload?.[0]?.payload as (typeof data)[number] | undefined) : undefined;
                    if (!s) return null;
                    return (
                      <ChartTooltipCard
                        title={s.label}
                        rows={[
                          { label: 'Pulses', value: fmtInt(s.count), color: s.color },
                          { label: 'Share of attempted', value: fmtPct(safeRatio(s.count, denominator)) },
                        ]}
                        footer={s.description}
                      />
                    );
                  }}
                />
              )}
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
            <div>
              <p className="text-[18px] leading-6 font-semibold tracking-[-0.01em] text-strong">
                <AnimatedFigure value={denominator} kind="compact" />
              </p>
              <p className="text-[13px] text-muted">{centerLabel}</p>
            </div>
          </div>
        </div>
        <ul className="w-full min-w-0" aria-label="Pulse outcomes">
          {slices.map((s) => (
            <li key={s.key}>
              <button
                type="button"
                onMouseEnter={() => setHover(s.key)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(s.key)}
                onBlur={() => setHover(null)}
                title={s.description}
                className={cx(
                  'flex w-full items-center justify-between gap-3 rounded-[6px] px-2 py-[5px] text-left text-[13.5px] transition-colors',
                  hover === s.key ? 'bg-hover' : '',
                )}
              >
                <span className={cx('flex min-w-0 items-center gap-2', s.count === 0 ? 'text-muted' : 'text-ink')}>
                  <span className="size-2 shrink-0 rounded-[2px]" style={{ background: s.color }} aria-hidden />
                  <span className="truncate leading-snug">{s.label}</span>
                </span>
                <span className="tabular shrink-0 text-[13px]">
                  <span className={cx('font-medium', s.count === 0 ? 'text-muted' : 'text-strong')}>{fmtInt(s.count)}</span>
                  <span className="ml-2 inline-block w-12 text-right text-muted">{fmtPct(safeRatio(s.count, denominator))}</span>
                </span>
              </button>
            </li>
          ))}
          {breakdown.unaccounted !== 0 && (
            <li className="px-2 text-[13px] text-warn">{fmtInt(breakdown.unaccounted)} pulses not accounted for by these categories.</li>
          )}
        </ul>
      </div>
    </div>
  );
}
