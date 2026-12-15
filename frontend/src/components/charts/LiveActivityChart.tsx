import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { ProgressData } from '../../api/types';
import { fmtCompact, fmtInt } from '../../lib/format';
import { still } from '../../motion/presence';
import { ChartTooltipCard } from './ChartTooltip';
import { AXIS_TICK, CHART_SURFACE, CURSOR, GRID_DASH, GRID_STROKE, SERIES } from './chartTheme';

interface Pt {
  t: number;
  sent_ok: number;
  received: number;
  outstanding: number;
  phase: string;
}

function toPoints(progress: ProgressData[]): Pt[] {
  return progress.map((p) => ({
    t: Math.round(p.elapsed_ms) / 1000,
    sent_ok: p.sent_ok,
    received: p.received,
    outstanding: p.outstanding,
    phase: p.phase,
  }));
}

const LINE = 1.75;

/**
 * Cumulative sent vs received pulses from engine progress events (counters, not latency).
 * Sent OK is a solid line; Received is a dashed line with point markers, so both remain
 * visible when every sent pulse has been received and the lines coincide.
 */
export function LiveActivityChart({ progress }: { progress: ProgressData[] }) {
  const data = toPoints(progress);
  const animate = !still();
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
        <CartesianGrid stroke={GRID_STROKE} strokeDasharray={GRID_DASH} vertical={false} />
        <XAxis
          dataKey="t"
          type="number"
          domain={[0, 'dataMax']}
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={{ stroke: GRID_STROKE }}
          tickFormatter={(v: number) => `${v}s`}
          dy={4}
        />
        <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={52} tickFormatter={(v: number) => fmtCompact(v)} />
        <Tooltip
          cursor={CURSOR}
          content={({ active, payload }) => {
            const p = active ? (payload?.[0]?.payload as Pt | undefined) : undefined;
            if (!p) return null;
            return (
              <ChartTooltipCard
                title={`${p.t.toFixed(1)} s elapsed`}
                rows={[
                  { label: 'Sent OK', value: fmtInt(p.sent_ok), color: SERIES.sent },
                  { label: 'Received', value: fmtInt(p.received), color: SERIES.received },
                  { label: 'Outstanding (observed)', value: fmtInt(p.outstanding) },
                ]}
                footer={`Phase: ${p.phase}`}
              />
            );
          }}
        />
        <Line type="monotone" dataKey="sent_ok" name="Sent OK" stroke={SERIES.sent} strokeWidth={LINE} dot={false} activeDot={{ r: 3.5, stroke: CHART_SURFACE, strokeWidth: 1.5 }} isAnimationActive={animate} animationDuration={300} />
        <Line
          type="monotone"
          dataKey="received"
          name="Received"
          stroke={SERIES.received}
          strokeWidth={LINE}
          strokeDasharray="5 4"
          dot={{ r: 2.5, fill: SERIES.received, stroke: CHART_SURFACE, strokeWidth: 1.25 }}
          activeDot={{ r: 3.5, stroke: CHART_SURFACE, strokeWidth: 1.5 }}
          isAnimationActive={animate}
          animationDuration={300}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}

/** Observed outstanding (sent OK − received) over time. Not kernel queue occupancy. */
export function OutstandingSparkline({ progress }: { progress: ProgressData[] }) {
  const data = toPoints(progress);
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 4, right: 2, bottom: 2, left: 2 }}>
        <XAxis dataKey="t" type="number" domain={[0, 'dataMax']} hide />
        <YAxis hide domain={[0, (max: number) => Math.max(1, max)]} />
        <Tooltip
          cursor={CURSOR}
          content={({ active, payload }) => {
            const p = active ? (payload?.[0]?.payload as Pt | undefined) : undefined;
            if (!p) return null;
            return <ChartTooltipCard title={`${p.t.toFixed(1)} s elapsed`} rows={[{ label: 'Outstanding (observed)', value: fmtInt(p.outstanding), color: SERIES.outstanding }]} />;
          }}
        />
        <Line type="monotone" dataKey="outstanding" stroke={SERIES.outstanding} strokeWidth={1.5} dot={false} activeDot={{ r: 3, stroke: CHART_SURFACE, strokeWidth: 1.5 }} isAnimationActive={!still()} animationDuration={300} />
      </LineChart>
    </ResponsiveContainer>
  );
}
