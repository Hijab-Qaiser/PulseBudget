import { CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { DataSource, ExperimentStatus, Pattern } from '../../api/types';
import { fmtDateTime, fmtRate, fmtUs, PATTERN_LABEL } from '../../lib/format';
import { still } from '../../motion/presence';
import { ChartTooltipCard } from './ChartTooltip';
import { AXIS_LABEL, AXIS_TICK, CHART_SURFACE, CURSOR, GRID_DASH, GRID_STROKE, SERIES } from './chartTheme';

export interface TrendPoint {
  id: string;
  label: string;
  name: string;
  created_at: string;
  pattern: Pattern;
  rate: number;
  deadline_us: number;
  data_source: DataSource;
  status: ExperimentStatus;
  /** Cancelled/failed runs with a result: the figures cover only part of the planned run. */
  partial: boolean;
  p50: number | null;
  p99: number | null;
}

function tickUs(v: number): string {
  if (v >= 1000) return `${(v / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })}k`;
  return String(Math.round(v));
}

/** Completed runs get filled markers; partial results are hollow so they are never mistaken for full measurements. */
function marker(color: string, key: 'p50' | 'p99', selectedId: string | null | undefined) {
  return function Dot(props: unknown) {
    const { cx, cy, payload, index } = props as { cx?: number; cy?: number; payload: TrendPoint; index: number };
    if (cx === undefined || cy === undefined || payload[key] === null) return <g key={`${key}-${index}`} />;
    const sel = payload.id === selectedId;
    return (
      <g key={`${key}-${index}`}>
        {sel && <circle cx={cx} cy={cy} r={6.5} fill={CHART_SURFACE} stroke={color} strokeWidth={1.25} />}
        <circle cx={cx} cy={cy} r={3} fill={payload.partial ? CHART_SURFACE : color} stroke={payload.partial ? color : CHART_SURFACE} strokeWidth={1.5} />
      </g>
    );
  };
}

/** P50/P99 latency per experiment with a result (oldest → newest). One y-axis, µs. */
export function LatencyTrendChart({ data, selectedId, onSelect }: {
  data: TrendPoint[];
  selectedId?: string | null;
  onSelect?: (id: string) => void;
}) {
  const animate = !still();
  return (
    <div className="h-full w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart
          data={data}
          margin={{ top: 10, right: 10, bottom: 2, left: 0 }}
          onClick={(state) => {
            const idx = Number(state?.activeTooltipIndex);
            const p = Number.isInteger(idx) ? data[idx] : undefined;
            if (p && onSelect) onSelect(p.id);
          }}
        >
          <CartesianGrid stroke={GRID_STROKE} strokeDasharray={GRID_DASH} vertical={false} />
          <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: GRID_STROKE }} interval="preserveStartEnd" minTickGap={18} dy={4} />
          <YAxis
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={false}
            width={52}
            tickFormatter={tickUs}
            label={{ value: 'Latency (µs)', angle: -90, position: 'insideLeft', offset: 12, style: { ...AXIS_LABEL, textAnchor: 'middle' } }}
          />
          <Tooltip
            cursor={CURSOR}
            content={({ active, payload }) => {
              const p = active ? (payload?.[0]?.payload as TrendPoint | undefined) : undefined;
              if (!p) return null;
              return (
                <ChartTooltipCard
                  title={p.name}
                  subtitle={p.partial ? `Partial result · ${p.status}` : undefined}
                  rows={[
                    { label: 'P99', value: fmtUs(p.p99), color: SERIES.p99 },
                    { label: 'P50', value: fmtUs(p.p50), color: SERIES.p50 },
                    { label: 'Deadline', value: fmtUs(p.deadline_us) },
                    { label: 'Load', value: `${PATTERN_LABEL[p.pattern]} · ${fmtRate(p.rate)}` },
                  ]}
                  footer={`${fmtDateTime(p.created_at)} · ${p.data_source === 'synthetic' ? 'Synthetic preview, not QNX data' : 'Real QNX measurement'}`}
                />
              );
            }}
          />
          <Line type="monotone" dataKey="p99" name="P99" stroke={SERIES.p99} strokeWidth={1.75} strokeLinecap="round" connectNulls dot={marker(SERIES.p99, 'p99', selectedId)}
            activeDot={{ r: 4, stroke: CHART_SURFACE, strokeWidth: 1.5 }} animationDuration={600} isAnimationActive={animate} />
          <Line type="monotone" dataKey="p50" name="P50" stroke={SERIES.p50} strokeWidth={1.75} strokeLinecap="round" connectNulls dot={marker(SERIES.p50, 'p50', selectedId)}
            activeDot={{ r: 4, stroke: CHART_SURFACE, strokeWidth: 1.5 }} animationDuration={600} isAnimationActive={animate} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export interface LegendItem {
  label: string;
  color: string;
  /** line (default), dashed line, filled dot, or hollow dot. */
  kind?: 'line' | 'dashed' | 'dot' | 'hollow';
}

export function SeriesLegend({ items, className }: { items: LegendItem[]; className?: string }) {
  return (
    <ul className={`flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[13px] text-muted ${className ?? ''}`} aria-label="Legend">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          {i.kind === 'dot' || i.kind === 'hollow' ? (
            <span className="inline-block size-2 rounded-full border-[1.5px]" style={{ borderColor: i.color, background: i.kind === 'dot' ? i.color : 'transparent' }} aria-hidden />
          ) : (
            <span
              className="inline-block w-3.5"
              style={i.kind === 'dashed' ? { borderTop: `1.75px dashed ${i.color}` } : { borderTop: `1.75px solid ${i.color}` }}
              aria-hidden
            />
          )}
          {i.label}
        </li>
      ))}
    </ul>
  );
}
