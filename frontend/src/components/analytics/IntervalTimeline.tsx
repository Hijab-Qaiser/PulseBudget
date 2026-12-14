import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { IntervalRow } from '../../api/types';
import { fmtInt, fmtUs } from '../../lib/format';
import { still } from '../../motion/presence';
import { ChartTooltipCard } from '../charts/ChartTooltip';
import { AXIS_TICK, CHART_SURFACE, GRID_DASH, GRID_STROKE, SERIES } from '../charts/chartTheme';
import { SeriesLegend } from '../charts/LatencyTrendChart';
import { RiseBar, type RiseBarProps } from './RiseBar';

interface Point { t: number; label: string; p50: number | null; p99: number | null; max: number | null; sent: number; received: number; late: number }

const toUs = (ns: number | null | undefined) => (ns === null || ns === undefined ? null : ns / 1000);
const DEADLINE = 'var(--warn)';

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
  const animate = !still();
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
      <div data-row style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 10, right: 8, bottom: 0, left: 0 }} barCategoryGap="30%">
            <CartesianGrid stroke={GRID_STROKE} strokeDasharray={GRID_DASH} vertical={false} />
            <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: GRID_STROKE }} interval="preserveStartEnd" minTickGap={18} dy={4} />
            <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={64} domain={[0, 'auto']} tickFormatter={(v: number) => (v === 0 ? '0' : fmtUs(v))} />
            <Tooltip
              cursor={{ fill: 'var(--hover)' }}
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
              <ReferenceLine y={deadlineUs} stroke={DEADLINE} strokeWidth={1} strokeDasharray="4 4" />
            )}
            <Bar dataKey="p99" name="P99" fill={SERIES.p99} maxBarSize={10} isAnimationActive={false} shape={(p: unknown) => { const b = p as RiseBarProps; return <RiseBar x={b.x} y={b.y} width={b.width} height={b.height} fill={b.fill} index={b.index} />; }} />
            <Line dataKey="p50" name="P50" stroke={SERIES.p50} strokeWidth={1.75} dot={{ r: 2, fill: SERIES.p50, strokeWidth: 0 }} activeDot={{ r: 3.5, stroke: CHART_SURFACE, strokeWidth: 1.5 }} connectNulls={false} isAnimationActive={animate} animationDuration={480} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div data-row className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <SeriesLegend items={[{ label: 'P99 per window', color: SERIES.p99, kind: 'dot' }, { label: 'P50 per window', color: SERIES.p50, kind: 'line' }, ...(deadlineInRange ? [{ label: `Deadline ${fmtUs(deadlineUs)}`, color: DEADLINE, kind: 'dashed' as const }] : [])]} />
        <span className="text-[13px] text-muted">
          {intervals.length} windows of {intervalMs} ms · hover for per-window max
          {deadlineUs !== null && !deadlineInRange && <> · deadline {fmtUs(deadlineUs)} is above every window's P99</>}
        </span>
      </div>
    </div>
  );
}
