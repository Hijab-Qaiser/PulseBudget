import { useEffect, useRef, useState } from 'react';
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useReducedMotion } from 'framer-motion';
import { History, Pause, Play, RotateCcw } from 'lucide-react';
import { api, ApiError } from '../../api/client';
import type { ReplayResponse } from '../../api/types';
import { fmtInt, fmtUs } from '../../lib/format';
import { ChartTooltipCard } from '../charts/ChartTooltip';
import { AXIS_TICK, CURSOR, GRID_STROKE, SERIES } from '../charts/chartTheme';
import { SeriesLegend } from '../charts/LatencyTrendChart';
import { ErrorState, SkeletonRows } from '../ui/States';

interface Loaded { id: string; data: ReplayResponse | null; error: ApiError | null }

/**
 * Plays back the stored per-interval frames of a finished run. Every frame is
 * a recorded row from GET /replay; playback only reveals them in order and is
 * labelled as a recording throughout. It never starts or simulates a run.
 */
export function ReplayPanel({ experimentId }: { experimentId: string }) {
  const reduce = useReducedMotion();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [cursor, setCursor] = useState<number | null>(null); // null = show all frames
  const [playing, setPlaying] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    api.replay(experimentId, ctrl.signal).then(
      (data) => setLoaded({ id: experimentId, data, error: null }),
      (e: unknown) => {
        if ((e as Error)?.name !== 'AbortError') setLoaded({ id: experimentId, data: null, error: e instanceof ApiError ? e : new ApiError(0, 'unknown', String(e)) });
      },
    );
    return () => ctrl.abort();
  }, [experimentId]);

  useEffect(() => () => { if (timer.current) window.clearInterval(timer.current); }, []);

  const current = loaded?.id === experimentId ? loaded : null;
  const frames = current?.data?.frames ?? [];

  const stop = () => {
    if (timer.current) window.clearInterval(timer.current);
    timer.current = null;
    setPlaying(false);
  };

  const play = () => {
    if (!frames.length) return;
    stop();
    if (reduce) { setCursor(null); return; } // no animated playback under reduced motion
    let i = cursor === null || cursor >= frames.length - 1 ? 0 : cursor;
    setCursor(i);
    setPlaying(true);
    // Fixed playback pace (not real time): ~2.5 s for the whole recording.
    const step = Math.max(40, Math.min(250, 2500 / frames.length));
    timer.current = window.setInterval(() => {
      i += 1;
      if (i >= frames.length) { stop(); setCursor(null); return; }
      setCursor(i);
    }, step);
  };

  if (!current) return <SkeletonRows rows={4} />;
  if (current.error || !current.data) return <ErrorState error={current.error ?? 'Replay unavailable'} title="Could not load the recorded timeline" />;
  if (!frames.length) return <p className="text-[13px] text-muted">This run has no recorded interval frames to replay.</p>;

  const data = current.data;
  const shownUpTo = cursor === null ? frames.length - 1 : cursor;
  const rows = frames.map((f, i) => ({
    label: `${((f.start_offset_ns / 1e6) / 1000).toFixed(1)} s`,
    sent: i <= shownUpTo ? f.sent_ok : null,
    received: i <= shownUpTo ? f.received : null,
    p99: i <= shownUpTo && f.latency_p99_ns != null ? f.latency_p99_ns / 1000 : null,
    late: f.deadline_violations ?? 0,
  }));
  const tMs = (frames[shownUpTo].start_offset_ns / 1e6) + data.interval_ms;
  const yMax = Math.max(...frames.map((f) => Math.max(f.sent_ok, f.received)), 1);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="inline-flex items-center gap-1.5 rounded-full bg-lavender-50 px-2.5 py-1 text-[12px] font-medium text-lavender-700 ring-1 ring-lavender/20 ring-inset">
          <History className="size-3.5" aria-hidden /> Historical recording · not a new run
        </p>
        <span className="font-mono text-[11.5px] text-subtle">{frames.length} windows · {data.interval_ms} ms each</span>
      </div>
      <div className="h-[170px]">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: 6, right: 6, bottom: 0, left: 0 }} barCategoryGap="20%">
            <CartesianGrid stroke={GRID_STROKE} vertical={false} />
            <XAxis dataKey="label" tick={{ ...AXIS_TICK, fontSize: 11 }} tickLine={false} axisLine={{ stroke: GRID_STROKE }} interval="preserveStartEnd" minTickGap={16} />
            <YAxis tick={{ ...AXIS_TICK, fontSize: 11 }} tickLine={false} axisLine={false} width={40} domain={[0, Math.ceil(yMax * 1.1)]} />
            <Tooltip
              cursor={{ fill: '#201A35', fillOpacity: 0.035, ...CURSOR }}
              content={({ active, payload, label }) => {
                if (!active || !payload?.length) return null;
                const p = payload[0].payload as (typeof rows)[number];
                if (p.sent === null) return null;
                return (
                  <ChartTooltipCard
                    title={`Recorded window at ${label}`}
                    rows={[
                      { label: 'Sent OK', value: fmtInt(p.sent), color: SERIES.sent },
                      { label: 'Received', value: fmtInt(p.received), color: SERIES.received },
                      { label: 'P99', value: fmtUs(p.p99) },
                      { label: 'Deadline misses', value: fmtInt(p.late) },
                    ]}
                  />
                );
              }}
            />
            <Bar dataKey="sent" fill={SERIES.sent} fillOpacity={0.3} radius={[3, 3, 0, 0]} isAnimationActive={false} />
            <Line dataKey="received" stroke={SERIES.received} strokeWidth={2} strokeDasharray="5 3" dot={{ r: 2.5, fill: SERIES.received, strokeWidth: 0 }} isAnimationActive={false} connectNulls={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      {/* Player: plays back stored frames at a fixed pace (not real time) */}
      <div className="glass-ink mt-3 flex items-center gap-3 rounded-full py-2 pr-4 pl-2 text-white">
        <button
          type="button"
          onClick={playing ? stop : play}
          aria-label={playing ? 'Pause playback of the recording' : 'Play back the recording'}
          className="press grid size-10 shrink-0 place-items-center rounded-full bg-white text-[#4b3bc0] shadow-[0_0_0_5px_rgb(255_255_255/0.14)]"
        >
          {playing ? <Pause className="size-4" fill="currentColor" aria-hidden /> : <Play className="ml-0.5 size-4" fill="currentColor" aria-hidden />}
        </button>
        <input
          type="range"
          className="pb-range pb-range--inverse min-w-0 flex-1"
          min={0}
          max={frames.length - 1}
          step={1}
          value={shownUpTo}
          onChange={(e) => { stop(); const v = Number(e.target.value); setCursor(v >= frames.length - 1 ? null : v); }}
          aria-label="Position in the recorded timeline"
          aria-valuetext={`Recorded t = ${(tMs / 1000).toFixed(1)} s of ${(data.send_window_ms / 1000).toFixed(1)} s`}
          style={{ ['--fill' as string]: `${frames.length > 1 ? (shownUpTo / (frames.length - 1)) * 100 : 100}%` }}
        />
        <span className="tabular shrink-0 font-mono text-[12px] text-white/85" aria-live="off">
          {(tMs / 1000).toFixed(1)} s<span className="text-white/50"> / {(data.send_window_ms / 1000).toFixed(1)} s</span>
        </span>
        <button
          type="button"
          onClick={() => { stop(); setCursor(null); }}
          disabled={cursor === null && !playing}
          aria-label="Show all frames"
          className="press grid size-8 shrink-0 place-items-center rounded-full text-white/80 transition-colors hover:bg-white/10 disabled:opacity-40"
        >
          <RotateCcw className="size-3.5" aria-hidden />
        </button>
      </div>
      <div className="mt-2.5">
        <SeriesLegend items={[{ label: 'Sent OK per window', color: SERIES.sent, kind: 'dot' }, { label: 'Received per window', color: SERIES.received, kind: 'dashed' }]} />
      </div>
    </div>
  );
}
