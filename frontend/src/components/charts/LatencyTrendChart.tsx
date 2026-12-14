import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { DataSource, ExperimentStatus, Pattern } from '../../api/types';
import { fmtDateTime, fmtRate, fmtUs, PATTERN_LABEL } from '../../lib/format';
import { useReducedMotion } from 'framer-motion';
import { ChartTooltipCard } from './ChartTooltip';
import { AXIS_LABEL, AXIS_TICK, CURSOR, GRID_STROKE, SERIES } from './chartTheme';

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
    const r = sel ? 5.5 : 4;
    return (
      <g key={`${key}-${index}`}>
        {sel && <circle cx={cx} cy={cy} r={11} fill={color} fillOpacity={0.16} />}
        {sel && <line x1={cx} x2={cx} y1={cy + 12} y2={9999} stroke={color} strokeOpacity={0.25} strokeDasharray="3 3" />}
        <circle cx={cx} cy={cy} r={r} fill={payload.partial ? '#fff' : color} stroke={payload.partial ? color : '#fff'} strokeWidth={payload.partial ? 2 : 2.5} />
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
  const animate = !useReducedMotion();
  return (
    <div className="h-full w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart
          data={data}
          margin={{ top: 14, right: 12, bottom: 4, left: 0 }}
          onClick={(state) => {
            const idx = Number(state?.activeTooltipIndex);
            const p = Number.isInteger(idx) ? data[idx] : undefined;
            if (p && onSelect) onSelect(p.id);
          }}
        >
          <defs>
            <linearGradient id="trend-p99" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={SERIES.p99} stopOpacity={0.22} />
              <stop offset="1" stopColor={SERIES.p99} stopOpacity={0} />
            </linearGradient>
            <linearGradient id="trend-p50" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={SERIES.p50} stopOpacity={0.16} />
              <stop offset="1" stopColor={SERIES.p50} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={GRID_STROKE} strokeDasharray="2 6" vertical={false} />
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
          <Area type="monotone" dataKey="p99" stroke="none" fill="url(#trend-p99)" connectNulls isAnimationActive={animate} animationDuration={900} tooltipType="none" legendType="none" />
          <Area type="monotone" dataKey="p50" stroke="none" fill="url(#trend-p50)" connectNulls isAnimationActive={animate} animationDuration={900} tooltipType="none" legendType="none" />
          <Line type="monotone" dataKey="p99" name="P99" stroke={SERIES.p99} strokeWidth={2.5} strokeLinecap="round" connectNulls dot={marker(SERIES.p99, 'p99', selectedId)}
            activeDot={{ r: 6, stroke: '#fff', strokeWidth: 2.5 }} animationDuration={900} isAnimationActive={animate} />
          <Line type="monotone" dataKey="p50" name="P50" stroke={SERIES.p50} strokeWidth={2.5} strokeLinecap="round" connectNulls dot={marker(SERIES.p50, 'p50', selectedId)}
            activeDot={{ r: 6, stroke: '#fff', strokeWidth: 2 }} animationDuration={900} isAnimationActive={animate} />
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
    <ul className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted ${className ?? ''}`} aria-label="Legend">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          {i.kind === 'dot' || i.kind === 'hollow' ? (
            <span className="inline-block size-2.5 rounded-full border-2" style={{ borderColor: i.color, background: i.kind === 'dot' ? i.color : '#fff' }} aria-hidden />
          ) : (
            <span
              className="inline-block w-4"
              style={i.kind === 'dashed' ? { borderTop: `2px dashed ${i.color}` } : { borderTop: `2px solid ${i.color}` }}
              aria-hidden
            />
          )}
          {i.label}
        </li>
      ))}
    </ul>
  );
}
