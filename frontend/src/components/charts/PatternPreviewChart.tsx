import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { PatternPreview } from '../../lib/patternPreview';
import { fmtCompact, fmtInt } from '../../lib/format';
import { useReducedMotion } from 'framer-motion';
import { ChartTooltipCard } from './ChartTooltip';
import { AXIS_TICK, GRID_STROKE } from './chartTheme';

/** Scheduled pulses per time bucket, computed from configuration (not measured). */
export function PatternPreviewChart({ preview }: { preview: PatternPreview }) {
  const animate = !useReducedMotion();
  const bin = preview.binMs;
  const fmtT = (ms: number) => (preview.windowMs >= 2000 ? `${(ms / 1000).toFixed(1)}s` : `${ms.toFixed(ms < 10 ? 1 : 0)}ms`);
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={preview.points} margin={{ top: 6, right: 8, bottom: 0, left: 0 }} barCategoryGap={1}>
        <defs>
          <linearGradient id="fill-preview" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#F34F7C" />
            <stop offset="1" stopColor="#FF817C" stopOpacity={0.75} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke={GRID_STROKE} vertical={false} />
        <XAxis dataKey="t_ms" tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: GRID_STROKE }} tickFormatter={fmtT} minTickGap={28} />
        <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={40} allowDecimals={false} tickFormatter={(v: number) => fmtCompact(v)} />
        <Tooltip
          cursor={{ fill: '#F34F7C', fillOpacity: 0.06 }}
          content={({ active, payload }) => {
            const p = active ? (payload?.[0]?.payload as { t_ms: number; pulses: number } | undefined) : undefined;
            if (!p) return null;
            return (
              <ChartTooltipCard
                title={`${fmtT(p.t_ms)} – ${fmtT(p.t_ms + bin)}`}
                rows={[{ label: 'Scheduled pulses', value: fmtInt(p.pulses), color: '#F34F7C' }]}
                footer="Configuration preview, not measured"
              />
            );
          }}
        />
        <Bar dataKey="pulses" fill="url(#fill-preview)" radius={[3, 3, 0, 0]} maxBarSize={24} animationDuration={450} isAnimationActive={animate} />
      </BarChart>
    </ResponsiveContainer>
  );
}
