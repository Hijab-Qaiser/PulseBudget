import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { PatternPreview } from '../../lib/patternPreview';
import { fmtCompact, fmtInt } from '../../lib/format';
import { still } from '../../motion/presence';
import { ChartTooltipCard } from './ChartTooltip';
import { AXIS_TICK, GRID_DASH, GRID_STROKE, SERIES } from './chartTheme';

/** Scheduled pulses per time bucket, computed from configuration (not measured). */
export function PatternPreviewChart({ preview }: { preview: PatternPreview }) {
  const bin = preview.binMs;
  const fmtT = (ms: number) => (preview.windowMs >= 2000 ? `${(ms / 1000).toFixed(1)}s` : `${ms.toFixed(ms < 10 ? 1 : 0)}ms`);
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={preview.points} margin={{ top: 6, right: 8, bottom: 0, left: 0 }} barCategoryGap={1}>
        <CartesianGrid stroke={GRID_STROKE} strokeDasharray={GRID_DASH} vertical={false} />
        <XAxis dataKey="t_ms" tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: GRID_STROKE }} tickFormatter={fmtT} minTickGap={28} />
        <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={40} allowDecimals={false} tickFormatter={(v: number) => fmtCompact(v)} />
        <Tooltip
          cursor={{ fill: 'var(--hover)' }}
          content={({ active, payload }) => {
            const p = active ? (payload?.[0]?.payload as { t_ms: number; pulses: number } | undefined) : undefined;
            if (!p) return null;
            return (
              <ChartTooltipCard
                title={`${fmtT(p.t_ms)} – ${fmtT(p.t_ms + bin)}`}
                rows={[{ label: 'Scheduled pulses', value: fmtInt(p.pulses), color: SERIES.sent }]}
                footer="Configuration preview, not measured"
              />
            );
          }}
        />
        <Bar dataKey="pulses" fill={SERIES.sent} radius={[2, 2, 0, 0]} maxBarSize={18} animationDuration={480} isAnimationActive={!still()} />
      </BarChart>
    </ResponsiveContainer>
  );
}
