import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useReducedMotion } from 'framer-motion';
import type { IntervalRow } from '../../api/types';
import { fmtInt, fmtUs } from '../../lib/format';
import { ChartTooltipCard } from '../charts/ChartTooltip';
import { AXIS_TICK, CURSOR, GRID_STROKE, SERIES } from '../charts/chartTheme';
import { SeriesLegend } from '../charts/LatencyTrendChart';

interface Point { t: number; label: string; p50: number | null; p99: number | null; max: number | null; sent: number; received: number; late: number }

const toUs = (ns: number | null | undefined) => (ns === null || ns === undefined ? null : ns / 1000);

/**
 * Per-window latency exactly as the engine recorded it (one row per interval).
 * Nothing is interpolated: windows without receipts have no bar.
 */
export function IntervalTimeline({ intervals, intervalMs, deadlineUs, height = 220 }: {
  intervals: IntervalRow[];
  intervalMs: number;
  deadlineUs: number | null;
  height?: number;
}) {
  const animate = !useReducedMotion();
  const data: Point[] = intervals.map((r) => {
    const t = r.start_offset_ns / 1e6;
    return {
      t,
      label: t >= 1000 ? `${(t / 1000).toFixed(1)} s` : `${Math.round(t)} ms`,
      p50: toUs(r.latency_p50_ns),
      p99: toUs(r.latency_p99_ns),
      max: toUs(r.latency_max_ns),
      sent: r.sent_ok,
      received: r.received,
      late: r.deadline_violations ?? 0,
    };
  });
  // Scale to the measured per-window P99 so the bars stay readable; the deadline
  // line is drawn only when it falls inside that range (otherwise it is stated).
  const peak = Math.max(...data.map((d) => d.p99 ?? 0));
  const yMax = (peak > 0 ? peak : deadlineUs ?? 1) * 1.15;
  const deadlineInRange = deadlineUs !== null && deadlineUs <= yMax;
  return (
    <div>
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 10, right: 8, bottom: 0, left: 0 }} barCategoryGap="22%">
            <CartesianGrid stroke={GRID_STROKE} vertical={false} />
            <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: GRID_STROKE }} interval="preserveStartEnd" minTickGap={18} dy={4} />
            <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={64} domain={[0, 'auto']} tickFormatter={(v: number) => (v === 0 ? '0' : fmtUs(v))} />
            <Tooltip
              cursor={{ fill: '#201A35', fillOpacity: 0.035, ...CURSOR }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const p = payload[0].payload as Point;
                return (
                  <ChartTooltipCard
                    title={`Window ${p.label} – ${p.t + intervalMs >= 1000 ? `${((p.t + intervalMs) / 1000).toFixed(1)} s` : `${Math.round(p.t + intervalMs)} ms`}`}
                    rows={[
                      { label: 'P99', value: fmtUs(p.p99), color: SERIES.p99 },
                      { label: 'P50', value: fmtUs(p.p50), color: SERIES.p50 },
                      { label: 'Max', value: fmtUs(p.max) },
                      { label: 'Sent OK · received', value: `${fmtInt(p.sent)} · ${fmtInt(p.received)}` },
                      { label: 'Deadline misses', value: fmtInt(p.late) },
                    ]}
                    footer="Measured within this window by the engine"
                  />
                );
              }}
            />
            {deadlineInRange && (
              <ReferenceLine y={deadlineUs} stroke="#C98A0E" strokeDasharray="4 4" />
            )}
            <Bar dataKey="p99" name="P99" fill={SERIES.p99} fillOpacity={0.78} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={animate} animationDuration={700} />
            <Line dataKey="p50" name="P50" stroke={SERIES.p50} strokeWidth={2} dot={{ r: 2.5, fill: SERIES.p50, strokeWidth: 0 }} activeDot={{ r: 4 }} connectNulls={false} isAnimationActive={animate} animationDuration={700} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <SeriesLegend items={[{ label: 'P99 per window', color: SERIES.p99, kind: 'dot' }, { label: 'P50 per window', color: SERIES.p50, kind: 'line' }, ...(deadlineInRange ? [{ label: `Deadline ${fmtUs(deadlineUs)}`, color: '#C98A0E', kind: 'dashed' as const }] : [])]} />
        <span className="text-[12px] text-subtle">
          {intervals.length} windows of {intervalMs} ms · hover for per-window max
          {deadlineUs !== null && !deadlineInRange && <> · deadline {fmtUs(deadlineUs)} is above every window's P99</>}
        </span>
      </div>
    </div>
  );
}
