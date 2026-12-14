import { useMemo, useState, useSyncExternalStore } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useReducedMotion } from 'framer-motion';
import { Maximize2 } from 'lucide-react';
import type { MetricsResponse } from '../../api/types';
import { buildBuckets, bucketLabelFor, type Bucket } from '../../lib/histogram';
import { fmtInt, fmtPct, fmtUs, safeRatio } from '../../lib/format';
import { cx } from '../../lib/cx';
import { ChartTooltipCard } from '../charts/ChartTooltip';
import { AXIS_TICK, CURSOR, GRID_STROKE, SERIES } from '../charts/chartTheme';
import { Segmented } from '../ui/Controls';
import { Dialog } from '../ui/Overlay';
import { EmptyState } from '../ui/States';
import { BarChart3 } from 'lucide-react';

const MARKERS = [
  { key: 'p50', label: 'P50', color: SERIES.p50 },
  { key: 'p95', label: 'P95', color: SERIES.sent },
  { key: 'p99', label: 'P99', color: SERIES.p99 },
  { key: 'deadline', label: 'Deadline', color: '#C98A0E' },
] as const;
type MarkerKey = (typeof MARKERS)[number]['key'];

const LATE = '#E8A21A';
const ROW_H = 20;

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

/** Glass pill label drawn above a reference line (Recharts passes viewBox). */
function MarkerLabel({ viewBox, text, color, row }: { viewBox?: { x?: number; y?: number }; text: string; color: string; row: number }) {
  if (viewBox?.x == null || viewBox.y == null) return null;
  const w = text.length * 6.6 + 14;
  const y = viewBox.y - 8 - row * ROW_H;
  return (
    <g pointerEvents="none">
      {row > 0 && <line x1={viewBox.x} x2={viewBox.x} y1={y} y2={viewBox.y} stroke={color} strokeOpacity="0.45" strokeDasharray="2 2" />}
      <rect x={viewBox.x - w / 2} y={y - 15} width={w} height={17} rx={8.5} fill="rgba(255,255,255,0.92)" stroke={color} strokeOpacity="0.35" />
      <text x={viewBox.x} y={y - 3} textAnchor="middle" fill={color} fontSize={11} fontWeight={650} fontFamily="Inter, sans-serif">{text}</text>
    </g>
  );
}

/** Two-line bucket tick: lower bound over upper bound, so neighbours never collide. */
function BucketTick({ x, y, payload }: { x?: number; y?: number; payload?: { value: string } }) {
  if (x == null || y == null || !payload) return null;
  const [a, b] = payload.value.split('–');
  return (
    <text x={x} y={y + 10} textAnchor="middle" fill={AXIS_TICK.fill} fontSize={10.5} fontFamily={AXIS_TICK.fontFamily}>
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
  const animate = !useReducedMotion();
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
          <defs>
            <linearGradient id="hist-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#7b68ee" />
              <stop offset="0.55" stopColor="#a99df5" />
              <stop offset="1" stopColor="#e3defc" />
            </linearGradient>
            <linearGradient id="hist-late" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={LATE} />
              <stop offset="1" stopColor="#f6d38b" />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={GRID_STROKE} strokeDasharray="2 6" vertical={false} />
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
            cursor={{ ...CURSOR, fill: '#201A35', fillOpacity: 0.03 }}
            content={({ active, payload }) => {
              const b = active ? (payload?.[0]?.payload as Bucket | undefined) : undefined;
              if (!b) return null;
              return (
                <ChartTooltipCard
                  title={b.label}
                  subtitle={b.aboveDeadline ? 'Entirely above the deadline' : b.containsDeadline ? 'Contains the deadline' : undefined}
                  rows={[
                    { label: 'Pulses', value: fmtInt(b.count), color: b.aboveDeadline ? LATE : SERIES.p50 },
                    { label: 'Share of received', value: fmtPct(safeRatio(b.count, total), 2) },
                  ]}
                  footer="Engine histogram bucket (log₂ widths)"
                />
              );
            }}
          />
          <Bar dataKey="plot" radius={[8, 8, 3, 3]} isAnimationActive={animate} animationDuration={700} animationEasing="ease-out">
            {data.map((b) => <Cell key={b.index} fill={b.aboveDeadline ? 'url(#hist-late)' : 'url(#hist-fill)'} />)}
          </Bar>
          {MARKERS.map((m) => markers[m.key] && pos[m.key] ? (
            <ReferenceLine
              key={m.key}
              x={pos[m.key]!}
              stroke={m.color}
              strokeWidth={1.5}
              strokeDasharray={m.key === 'deadline' ? '5 4' : undefined}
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
      <EmptyState icon={BarChart3} title="No latency histogram">
        The engine returned no histogram buckets for this run (no pulses were received, or histogram collection was unavailable).
      </EmptyState>
    );
  }

  const controls = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div role="group" aria-label="Markers" className="flex flex-wrap items-center gap-1.5">
        {MARKERS.map((m) => (
          <button
            key={m.key}
            type="button"
            aria-pressed={markers[m.key]}
            onClick={() => setMarkers((s) => ({ ...s, [m.key]: !s[m.key] }))}
            className={cx(
              'press inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium transition-colors',
              markers[m.key] ? 'bg-white/90 text-plum ring-1 ring-plum/[0.08] shadow-[inset_0_1px_0_#fff,0_2px_6px_-3px_rgb(55_36_92/0.25)]' : 'text-subtle ring-1 ring-transparent hover:text-plum',
            )}
          >
            <span className="inline-block w-3" style={{ borderTop: `2px ${m.key === 'deadline' ? 'dashed' : 'solid'} ${markers[m.key] ? m.color : '#C9C3D2'}` }} aria-hidden />
            {m.label}
            <span className="font-mono text-[11.5px] text-muted">{values[m.key]}</span>
          </button>
        ))}
      </div>
      <Segmented<'linear' | 'log'> label="Count scale" size="sm" value={scale} onChange={setScale} options={[{ value: 'linear', label: 'Linear' }, { value: 'log', label: 'Log' }]} />
    </div>
  );

  return (
    <div>
      <div className="mb-3 flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">{controls}</div>
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="grid size-7 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-plum/5 hover:text-plum"
          aria-label="Expand latency distribution"
          title="Expand"
        >
          <Maximize2 className="size-3.5" aria-hidden />
        </button>
      </div>
      <Chart buckets={buckets} markers={markers} scale={scale} metrics={metrics} height={height} />
      <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted">
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-[#b3aaf5]" aria-hidden />Within deadline</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: LATE }} aria-hidden />Bucket entirely above the deadline</span>
        <span>Bars count pulses per engine log₂ bucket; {fmtInt(lat.count)} received pulses.</span>
      </p>
      <Dialog open={expanded} onClose={() => setExpanded(false)} title={title ?? 'Latency distribution'} subtitle="Engine histogram buckets with percentile markers">
        <div className="mb-4">{controls}</div>
        <Chart buckets={buckets} markers={markers} scale={scale} metrics={metrics} height={460} />
      </Dialog>
    </div>
  );
}
