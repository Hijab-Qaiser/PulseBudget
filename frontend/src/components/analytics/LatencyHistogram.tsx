import { Fragment, useMemo, useState, useSyncExternalStore } from 'react';
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Maximize2 } from 'lucide-react';
import type { MetricsResponse } from '../../api/types';
import { buildBuckets, bucketLabelFor, type Bucket } from '../../lib/histogram';
import { fmtInt, fmtPct, fmtUs, safeRatio } from '../../lib/format';
import { cx } from '../../lib/cx';
import { ChartTooltipCard } from '../charts/ChartTooltip';
import { AXIS_TICK, CHART_SURFACE, GRID_DASH, GRID_STROKE, SERIES } from '../charts/chartTheme';
import { Segmented } from '../ui/Controls';
import { Dialog } from '../ui/Overlay';
import { EmptyState } from '../ui/States';
import { RiseBar, type RiseBarProps } from './RiseBar';

// Columns stay quiet so the thin rules read over them. The rules are told apart
// by their labels, so only the deadline (the thing to watch) takes its own ink.
const WITHIN = SERIES.p50;
const LATE = 'var(--warn)';
const RULE = 'var(--strong)';

const MARKERS = [
  { key: 'p50', label: 'P50', color: RULE },
  { key: 'p95', label: 'P95', color: RULE },
  { key: 'p99', label: 'P99', color: RULE },
  { key: 'deadline', label: 'Deadline', color: LATE },
] as const;
type MarkerKey = (typeof MARKERS)[number]['key'];

const ROW_H = 18;

const NARROW = '(max-width: 640px)';
const subscribeNarrow = (cb: () => void) => {
  const mq = window.matchMedia?.(NARROW);
  mq?.addEventListener('change', cb);
  return () => mq?.removeEventListener('change', cb);
};
/** Phones get fewer bucket ticks so two-line labels never overlap. */
const useNarrow = () => useSyncExternalStore(subscribeNarrow, () => !!window.matchMedia?.(NARROW).matches, () => false);

/**
 * Stack marker labels in rows so markers on the same or neighbouring buckets
 * never overlap: each label takes the lowest row whose previous label is at
 * least two buckets away.
 */
function labelRows(entries: { key: MarkerKey; index: number }[]) {
  const rows: Partial<Record<MarkerKey, number>> = {};
  const last: number[] = [];
  for (const e of [...entries].sort((a, b) => a.index - b.index)) {
    let r = 0;
    while (last[r] !== undefined && e.index - last[r] < 2) r++;
    last[r] = e.index;
    rows[e.key] = r;
  }
  return { rows, depth: last.length };
}

/** Plain label drawn above a reference line (Recharts passes viewBox). */
function MarkerLabel({ viewBox, text, color, row }: { viewBox?: { x?: number; y?: number }; text: string; color: string; row: number }) {
  if (viewBox?.x == null || viewBox.y == null) return null;
  const y = viewBox.y - 6 - row * ROW_H;
  return (
    <g pointerEvents="none">
      {row > 0 && <line x1={viewBox.x} x2={viewBox.x} y1={y + 2} y2={viewBox.y} stroke={color} strokeOpacity="0.4" strokeDasharray="2 3" />}
      <text x={viewBox.x} y={y} textAnchor="middle" fill={color} stroke={CHART_SURFACE} strokeWidth={3} paintOrder="stroke" fontSize={11.5} fontWeight={500} fontFamily={AXIS_TICK.fontFamily}>{text}</text>
    </g>
  );
}

/** Two-line bucket tick: lower bound over upper bound, so neighbours never collide. */
function BucketTick({ x, y, payload }: { x?: number; y?: number; payload?: { value: string } }) {
  if (x == null || y == null || !payload) return null;
  const [a, b] = payload.value.split('–');
  return (
    <text x={x} y={y + 10} textAnchor="middle" fill={AXIS_TICK.fill} fontSize={11} fontFamily={AXIS_TICK.fontFamily}>
      <tspan x={x}>{b ? `${a}–` : a}</tspan>
      {b && <tspan x={x} dy={12}>{b}</tspan>}
    </text>
  );
}

function Chart({ buckets, markers, scale, metrics, height }: {
  buckets: Bucket[];
  markers: Record<MarkerKey, boolean>;
  scale: 'linear' | 'log';
  metrics: MetricsResponse;
  height: number;
}) {
  const lat = metrics.measured.latency_us;
  const total = lat.count ?? buckets.reduce((a, b) => a + b.count, 0);
  const pos: Record<MarkerKey, string | null> = {
    p50: bucketLabelFor(buckets, lat.p50),
    p95: bucketLabelFor(buckets, lat.p95),
    p99: bucketLabelFor(buckets, lat.p99),
    deadline: buckets.find((b) => b.containsDeadline)?.label ?? null,
  };
  const indexOf = (label: string | null) => (label ? buckets.findIndex((b) => b.label === label) : -1);
  const active = MARKERS.filter((m) => markers[m.key] && pos[m.key]).map((m) => ({ key: m.key, index: indexOf(pos[m.key]) }));
  const { rows, depth } = labelRows(active);
  const narrow = useNarrow();
  const tickEvery = Math.max(0, Math.ceil(buckets.length / (narrow && height < 400 ? 4 : 9)) - 1);
  // Log scale cannot show zero; empty buckets render as no bar.
  const data = buckets.map((b) => ({ ...b, plot: scale === 'log' ? (b.count > 0 ? b.count : null) : b.count }));
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 14 + Math.max(1, depth) * ROW_H, right: 12, bottom: 18, left: 0 }} barCategoryGap="16%">
          <CartesianGrid stroke={GRID_STROKE} strokeDasharray={GRID_DASH} vertical={false} />
          <XAxis dataKey="label" tick={<BucketTick />} tickLine={false} axisLine={{ stroke: GRID_STROKE }} interval={tickEvery} height={34} />
          <YAxis
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={false}
            width={48}
            scale={scale}
            domain={scale === 'log' ? [0.8, 'auto'] : [0, 'auto']}
            allowDataOverflow
            tickFormatter={(v: number) => fmtInt(v)}
          />
          <Tooltip
            cursor={{ fill: 'var(--hover)' }}
            content={({ active, payload }) => {
              const b = active ? (payload?.[0]?.payload as Bucket | undefined) : undefined;
              if (!b) return null;
              return (
                <ChartTooltipCard
                  title={b.label}
                  subtitle={b.aboveDeadline ? 'Entirely above the deadline' : b.containsDeadline ? 'Contains the deadline' : undefined}
                  rows={[
                    { label: 'Pulses', value: fmtInt(b.count), color: b.aboveDeadline ? LATE : WITHIN },
                    { label: 'Share of received', value: fmtPct(safeRatio(b.count, total), 2) },
                  ]}
                  footer="Engine histogram bucket (log₂ widths)"
                />
              );
            }}
          />
          {/* Keyed on the scale so a change of scale re-draws the columns from the baseline instead of swapping them. */}
          <Bar
            key={scale}
            dataKey="plot"
            isAnimationActive={false}
            shape={(p: unknown) => {
              const bar = p as RiseBarProps & { payload?: Bucket };
              return <RiseBar x={bar.x} y={bar.y} width={bar.width} height={bar.height} index={bar.payload?.index ?? bar.index} fill={bar.payload?.aboveDeadline ? LATE : WITHIN} />;
            }}
          />
          {MARKERS.map((m) => markers[m.key] && pos[m.key] ? (
            <ReferenceLine
              key={m.key}
              x={pos[m.key]!}
              stroke={m.color}
              strokeWidth={1}
              strokeDasharray={m.key === 'deadline' ? '4 4' : undefined}
              ifOverflow="extendDomain"
              label={<MarkerLabel text={m.label} color={m.color} row={rows[m.key] ?? 0} />}
            />
          ) : null)}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/**
 * Latency distribution from the engine's histogram buckets. Percentile markers
 * sit on the bucket that contains each percentile (the engine reports exact
 * percentiles separately; the bucket only locates them on this axis).
 */
export function LatencyHistogram({ metrics, height = 300, title }: { metrics: MetricsResponse; height?: number; title?: string }) {
  const [markers, setMarkers] = useState<Record<MarkerKey, boolean>>({ p50: true, p95: false, p99: true, deadline: true });
  const [scale, setScale] = useState<'linear' | 'log'>('linear');
  const [expanded, setExpanded] = useState(false);
  const buckets = useMemo(() => buildBuckets(metrics.histogram, metrics.measured.deadline_threshold_us), [metrics]);
  const lat = metrics.measured.latency_us;
  const values: Record<MarkerKey, string> = { p50: fmtUs(lat.p50), p95: fmtUs(lat.p95), p99: fmtUs(lat.p99), deadline: fmtUs(metrics.measured.deadline_threshold_us) };

  if (!buckets.length) {
    return (
      <EmptyState title="No latency histogram">
        The engine returned no histogram buckets for this run (no pulses were received, or histogram collection was unavailable).
      </EmptyState>
    );
  }

  const controls = (
    <div role="group" aria-label="Markers" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13.5px]">
      {MARKERS.map((m, i) => (
        <Fragment key={m.key}>
          {i > 0 && <span className="h-3.5 w-px shrink-0 bg-line-strong" aria-hidden />}
          <button
            type="button"
            aria-pressed={markers[m.key]}
            onClick={() => setMarkers((s) => ({ ...s, [m.key]: !s[m.key] }))}
            className={cx(
              'inline-flex h-[29px] items-center gap-1.5 rounded-[4px] font-medium whitespace-nowrap transition-colors',
              markers[m.key] ? 'text-strong' : 'text-quiet hover:text-ink',
            )}
          >
            {m.label}
            <span className={cx('tabular font-normal transition-colors', markers[m.key] ? (m.key === 'deadline' ? 'text-warn' : 'text-muted') : 'text-quiet')}>{values[m.key]}</span>
          </button>
        </Fragment>
      ))}
    </div>
  );
  const scaleSwitch = (
    <Segmented<'linear' | 'log'> label="Count scale" size="sm" value={scale} onChange={setScale} options={[{ value: 'linear', label: 'Linear' }, { value: 'log', label: 'Log' }]} />
  );

  return (
    <div>
      <div data-row className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        {controls}
        <div className="flex items-center gap-3">
          {scaleSwitch}
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="grid size-[29px] shrink-0 place-items-center rounded-ctl text-muted transition-colors hover:bg-hover hover:text-strong"
            aria-label="Expand latency distribution"
            title="Expand"
          >
            <Maximize2 className="size-4" strokeWidth={1.75} aria-hidden />
          </button>
        </div>
      </div>
      <div data-row>
        <Chart buckets={buckets} markers={markers} scale={scale} metrics={metrics} height={height} />
      </div>
      <p data-row className="mt-2 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[13px] text-muted">
        <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-[2px]" style={{ background: WITHIN }} aria-hidden />Within deadline</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-[2px]" style={{ background: LATE }} aria-hidden />Bucket entirely above the deadline</span>
        <span>Bars count pulses per engine log₂ bucket; {fmtInt(lat.count)} received pulses.</span>
      </p>
      <Dialog open={expanded} onClose={() => setExpanded(false)} title={title ?? 'Latency distribution'} subtitle="Engine histogram buckets with percentile markers">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">{controls}{scaleSwitch}</div>
        <Chart buckets={buckets} markers={markers} scale={scale} metrics={metrics} height={460} />
      </Dialog>
    </div>
  );
}
