import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Activity, ArrowRight, ArrowUpRight, ChartSpline, FlaskConical, PieChart as PieIcon, Table2 } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { api, ApiError } from '../api/client';
import type { DataSource, ExperimentRecord, MetricsResponse, Pattern } from '../api/types';
import { TopBar } from '../components/layout/TopBar';
import { Card, CardHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { DataSourceBadge, PartialBadge } from '../components/ui/Badges';
import { Segmented } from '../components/ui/Controls';
import { EmptyState, ErrorState, Notice, Skeleton } from '../components/ui/States';
import { LatencyTrendChart, SeriesLegend, type TrendPoint } from '../components/charts/LatencyTrendChart';
import { SERIES } from '../components/charts/chartTheme';
import { OutcomeDonut } from '../components/charts/OutcomeDonut';
import { ConnectivityPanel } from '../components/command/ConnectivityPanel';
import { PulseField } from '../components/command/PulseField';
import { AnimatedFigure } from '../components/motion/AnimatedNumber';
import { useLabSession } from '../context/LabSession';
import { RecentExperimentsTable } from '../components/command/RecentExperimentsTable';
import { useSystemStatus } from '../context/SystemStatus';
import { outcomeBreakdown } from '../lib/outcomes';
import { endToEndRatio, isCompleteMeasurement, isPartialRecord, METRIC_HELP, SOURCE_LABEL } from '../lib/experiments';
import { fmtCompact, fmtDateTime, fmtPct, fmtRate, fmtUs, PATTERN_LABEL } from '../lib/format';
import { EASE_OUT, stagger } from '../lib/motion';
import { cx } from '../lib/cx';

type PatternFilter = 'all' | Pattern;

export function CommandCentre() {
  const navigate = useNavigate();
  const reduce = useReducedMotion();
  const { health } = useSystemStatus();
  const session = useLabSession();
  const liveRun = session.stream.status === 'running' || session.stream.status === 'queued';
  const liveProgress = session.stream.latestProgress;
  const [records, setRecords] = useState<ExperimentRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  const [scope, setScope] = useState<DataSource>('qnx_native_engine');
  const [patternFilter, setPatternFilter] = useState<PatternFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tableView, setTableView] = useState(false);
  const [metrics, setMetrics] = useState<{ id: string; data: MetricsResponse | null; error: ApiError | null } | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  // Reload when an experiment starts/finishes (health tracks the active id), while one is active, and on retry.
  const activeId = health?.active_experiment_id ?? null;
  useEffect(() => {
    const ctrl = new AbortController();
    const fetchList = () =>
      api.listExperiments({ limit: 500 }, ctrl.signal).then(
        (res) => {
          setRecords(res.items);
          setTotal(res.total);
          setError(null);
          setLoading(false);
        },
        (e: unknown) => {
          if ((e as Error)?.name === 'AbortError') return;
          setError(e instanceof ApiError ? e : new ApiError(0, 'unknown', String(e)));
          setLoading(false);
        },
      );
    void fetchList();
    const t = activeId ? setInterval(() => void fetchList(), 5000) : undefined;
    return () => { ctrl.abort(); if (t) clearInterval(t); };
  }, [activeId, reloadToken]);
  const reload = () => setReloadToken((n) => n + 1);

  const inScope = useMemo(() => records.filter((r) => r.data_source === scope), [records, scope]);
  const counts = useMemo(() => ({
    qnx: records.filter((r) => r.data_source === 'qnx_native_engine').length,
    synthetic: records.filter((r) => r.data_source === 'synthetic').length,
  }), [records]);

  // KPIs aggregate complete measurements only; partial results are shown, but never mixed in.
  const completeRuns = useMemo(() => inScope.filter(isCompleteMeasurement), [inScope]);
  const partialRuns = useMemo(() => inScope.filter(isPartialRecord), [inScope]);
  const latest = completeRuns[0] ?? null; // list is newest first

  const trend: TrendPoint[] = useMemo(() => inScope
    .filter((r) => r.has_result && r.summary)
    .filter((r) => patternFilter === 'all' || r.config.pattern === patternFilter)
    .filter((r) => r.summary?.latency_p50_us != null || r.summary?.latency_p99_us != null)
    .slice(0, 40)
    .reverse()
    .map((r, i) => ({
      id: r.id,
      label: `#${i + 1}`,
      name: r.name,
      created_at: r.created_at,
      pattern: r.config.pattern,
      rate: r.config.rate,
      deadline_us: r.config.deadline_us,
      data_source: r.data_source,
      status: r.status,
      partial: isPartialRecord(r),
      p50: r.summary?.latency_p50_us ?? null,
      p99: r.summary?.latency_p99_us ?? null,
    })), [inScope, patternFilter]);

  const withResults = useMemo(() => inScope.filter((r) => r.has_result && r.summary), [inScope]);
  const focusId = selectedId && withResults.some((r) => r.id === selectedId) ? selectedId : latest?.id ?? null;
  const focusRecord = withResults.find((r) => r.id === focusId) ?? null;

  useEffect(() => {
    if (!focusId) return undefined;
    const ctrl = new AbortController();
    api.metrics(focusId, ctrl.signal).then(
      (data) => setMetrics({ id: focusId, data, error: null }),
      (e: unknown) => {
        if ((e as Error)?.name !== 'AbortError') setMetrics({ id: focusId, data: null, error: e instanceof ApiError ? e : null });
      },
    );
    return () => ctrl.abort();
  }, [focusId]);

  const focusMetrics = metrics && metrics.id === focusId ? metrics : null;
  const latestMetrics = metrics && latest && metrics.id === latest.id ? metrics.data : null;

  const sum = (pick: (r: ExperimentRecord) => number | null | undefined) =>
    completeRuns.length ? completeRuns.reduce((a, r) => a + (pick(r) ?? 0), 0) : null;
  const sendFailures = sum((r) => r.summary?.send_failed);
  const violations = sum((r) => r.summary?.deadline_violations);
  const n = (k: ExperimentRecord['status']) => inScope.filter((r) => r.status === k).length;
  const synthetic = scope === 'synthetic';
  const runsNote = completeRuns.length
    ? `${completeRuns.length} completed run${completeRuns.length === 1 ? '' : 's'}${partialRuns.length ? ` · ${partialRuns.length} partial excluded` : ''}`
    : 'no completed runs yet';

  const p99 = latest?.summary?.latency_p99_us ?? null;
  const deadline = latest?.config.deadline_us ?? null;
  const headroom = p99 !== null && deadline ? p99 / deadline : null;
  const delivery = latest?.summary?.delivery_ratio ?? null;
  const endToEnd = endToEndRatio(latest?.summary);
  const liveDuration = session.runId ? records.find((r) => r.id === session.runId)?.config.duration_ms ?? null : null;
  const livePct = liveProgress && liveDuration ? Math.min(1, liveProgress.elapsed_ms / liveDuration) : null;

  return (
    <>
      <TopBar
        eyebrow="01 — OVERVIEW"
        title="Command Centre"
        description="The state of your QNX guest and every pulse measured on it."
        dataSource={
          <Segmented<DataSource>
            label="Data source shown in metrics and charts"
            size="sm"
            value={scope}
            onChange={(v) => { setScope(v); setSelectedId(null); }}
            options={[
              { value: 'qnx_native_engine', label: <>Real QNX <span className="font-mono text-subtle">{counts.qnx}</span></>, title: 'Measurements from the native engine on the QNX guest' },
              { value: 'synthetic', label: <>Synthetic <span className="font-mono text-subtle">{counts.synthetic}</span></>, title: 'Simulated offline previews: not QNX data' },
            ]}
          />
        }
      />

      {synthetic && (
        <Notice className="mb-6" icon={FlaskConical} title="Showing synthetic previews">
          Metrics and charts below show <strong>simulated previews</strong> generated offline. They are not QNX measurements and say nothing about real QNX performance.
        </Notice>
      )}

      <div className="grid grid-cols-1 gap-4 lg:gap-6 xl:grid-cols-12">
        {/* ── Hero: editorial statement + illustrative pulse field ───────────── */}
        <Card surface="glass" flush tilt={1.5} delay={stagger(0)} className="overflow-hidden xl:col-span-7" aria-label="Welcome">
          <div className="relative flex h-full min-h-[340px] flex-col">
            <div className="relative z-10 grid gap-5 p-6 sm:p-8 md:grid-cols-[1.25fr_1fr] md:items-end">
              <div>
                <p className="eyebrow">QNX 8.0 · MSGSENDPULSE</p>
                <h2 className="mt-3 text-[30px] leading-[1.04] font-bold tracking-[-0.045em] text-plum sm:text-[40px]">
                  Every pulse, <span className="text-brand-gradient">measured where it lands.</span>
                </h2>
              </div>
              <div>
                <p className="text-[14px] leading-relaxed text-muted">
                  Stress-test pulse delivery on a real QNX guest. Latency is timed inside the guest; guidance is rule-based and backed by evidence.
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button variant="primary" icon={FlaskConical} onClick={() => navigate('/lab')}>New experiment</Button>
                  <Button variant="secondary" icon={ArrowUpRight} onClick={() => navigate(latest ? `/analytics?id=${latest.id}` : '/analytics')}>Analyse latest</Button>
                </div>
              </div>
            </div>
            <div className="relative min-h-[150px] flex-1">
              <PulseField live={liveRun} className="absolute inset-0" />
              <span className="absolute bottom-4 left-6 rounded-full bg-white/70 px-2.5 py-1 font-mono text-[10.5px] text-muted ring-1 ring-white backdrop-blur sm:left-8">
                illustrative waveform · not measured data
              </span>
              {liveRun && (
                <button
                  type="button"
                  onClick={() => navigate('/lab')}
                  className="press absolute right-6 bottom-4 flex items-center gap-2 rounded-full bg-white/85 py-1.5 pr-3 pl-2 text-[12.5px] font-semibold text-plum shadow-[0_8px_20px_-10px_rgb(243_79_124/0.6)] ring-1 ring-white backdrop-blur sm:right-8"
                >
                  <span className="relative inline-flex size-2"><span className="absolute inset-0 animate-ping rounded-full bg-rose/60" /><span className="relative size-2 rounded-full bg-rose" /></span>
                  Live run {livePct !== null ? <span className="numeral">{fmtPct(livePct, 0)}</span> : null}
                  <ArrowRight className="size-3.5" aria-hidden />
                </button>
              )}
            </div>
          </div>
        </Card>

        {/* ── Signature metric: P99 of the latest complete run ──────────────── */}
        <Card as="div" surface="ink" tilt={3} delay={stagger(1)} className="flex flex-col justify-between overflow-hidden xl:col-span-5" aria-label="P99 latency, latest completed run">
          <svg className="pointer-events-none absolute top-[30%] right-0 h-28 w-[48%] opacity-20" viewBox="0 0 300 100" fill="none" preserveAspectRatio="none" aria-hidden>
            <path d="M0 60h80l10-26 14 52 12-70 12 44h162" stroke="#fff" strokeWidth="2" strokeLinejoin="round" />
          </svg>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="eyebrow !text-white/60">SIGNATURE METRIC</p>
              <p className="mt-1.5 text-[15px] font-semibold text-white/90">P99 latency</p>
            </div>
            {latest && <span className="rounded-full bg-white/15 px-2.5 py-1 text-[11.5px] font-medium text-white/85 ring-1 ring-white/20">latest completed run</span>}
          </div>
          <p className="numeral mt-4 text-[64px] leading-none text-white sm:text-[76px]">
            {loading ? <span className="inline-block h-16 w-40 animate-pulse rounded-2xl bg-white/15 align-middle" /> : <AnimatedFigure value={p99} kind="us" unitClassName="!text-white/60 !text-[0.32em] font-mono" />}
          </p>
          {latest && (
            <div className="mt-5">
              <div className="flex items-baseline justify-between text-[12.5px] text-white/75">
                <span className="truncate pr-3">{latest.name}</span>
                <span className="shrink-0 font-mono">deadline {fmtUs(deadline)}</span>
              </div>
              <div className="relative mt-2 h-2 overflow-hidden rounded-full bg-white/15" role="img" aria-label={`P99 is ${fmtPct(headroom, 0)} of the deadline`}>
                <motion.div
                  className={cx('h-full rounded-full', headroom !== null && headroom > 1 ? 'bg-gold' : 'bg-gradient-to-r from-[#7ff0dc] to-white')}
                  initial={reduce ? false : { width: 0 }}
                  animate={{ width: `${Math.min(100, (headroom ?? 0) * 100)}%` }}
                  transition={{ duration: 1, ease: EASE_OUT, delay: 0.35 }}
                />
              </div>
              <div className="mt-2 flex flex-wrap justify-between gap-2 text-[12.5px] text-white/75">
                <span>P99 uses <span className="font-mono text-white">{fmtPct(headroom, 0)}</span> of the deadline</span>
                <span>P50 <span className="font-mono text-white">{fmtUs(latest.summary?.latency_p50_us)}</span>{latestMetrics?.measured.latency_us.mean != null && <> · mean <span className="font-mono text-white">{fmtUs(latestMetrics.measured.latency_us.mean)}</span></>}</span>
              </div>
            </div>
          )}
          {!latest && !loading && <p className="mt-4 text-[13px] text-white/75">No completed runs yet: nothing is shown until a real measurement exists.</p>}
        </Card>

        {/* ── Vitals strip: one surface, four readings ───────────────────────── */}
        <Card surface="glass" flush delay={stagger(2)} className="xl:col-span-12" aria-label="Vitals">
          <div className="grid grid-cols-3 lg:grid-cols-4 [&>*]:p-4 sm:[&>*]:px-7 sm:[&>*]:py-6 [&>*:not(:first-child)]:border-plum/[0.07] [&>*:nth-child(n+3)]:border-l lg:[&>*:nth-child(2)]:border-l">
            <div className="relative col-span-3 flex items-center gap-4 border-b border-plum/[0.07] lg:col-span-1 lg:border-b-0" title={`${METRIC_HELP.delivered} ${METRIC_HELP.endToEnd}`}>
              <DeliveryRing value={delivery} />
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-muted">Delivered · of accepted</p>
                <p className="numeral text-[30px] leading-9 text-plum"><AnimatedFigure value={delivery} kind="pct2" /></p>
                <p className="truncate text-[12px] text-subtle">{latest?.summary ? `${fmtCompact(latest.summary.received)} of ${fmtCompact(latest.summary.sent_ok)} sent OK · latest run` : runsNote}</p>
                {latest?.summary && <p className="truncate text-[12px] text-subtle">end-to-end {fmtPct(endToEnd, 2)} of attempted</p>}
              </div>
            </div>
            <Vital label="Total experiments" value={loading ? null : inScope.length} note={`${n('completed')} completed${n('safety_stopped') ? ` · ${n('safety_stopped')} safety stop` : ''} · ${n('cancelled')} cancelled · ${n('failed')} failed`} />
            <Vital label="Pulse send failures" value={sendFailures} note={runsNote} warn={!!sendFailures} />
            <Vital label="Deadline violations" value={violations} note={runsNote} warn={!!violations} />
          </div>
        </Card>

        {/* ── Performance overview ───────────────────────────────────────────── */}
        <Card className="flex flex-col xl:col-span-8" delay={stagger(3)} aria-label="Performance overview">
          <CardHeader
            eyebrow="02 — LATENCY"
            title="Performance overview"
            subtitle="P50 and P99 per experiment, oldest to newest. Select a point to inspect its outcomes."
            action={
              <div className="flex items-center gap-2">
                <DataSourceBadge source={scope} compact />
                <Button size="sm" variant="ghost" icon={tableView ? Activity : Table2} onClick={() => setTableView((v) => !v)} aria-pressed={tableView}>
                  {tableView ? 'Chart' : 'Table'}
                </Button>
              </div>
            }
          />
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <Segmented<PatternFilter>
              label="Filter by stress pattern"
              size="sm"
              value={patternFilter}
              onChange={setPatternFilter}
              options={[
                { value: 'all', label: 'All' },
                { value: 'constant', label: 'Constant' },
                { value: 'burst', label: 'Burst' },
                { value: 'ramp', label: 'Ramp' },
              ]}
            />
            <SeriesLegend items={[
              { label: 'P99 latency', color: SERIES.p99 },
              { label: 'P50 latency', color: SERIES.p50 },
              { label: 'Partial result', color: '#8A8398', kind: 'hollow' },
            ]} />
          </div>
          <div className="min-h-[300px] flex-1">
            {loading ? (
              <Skeleton className="h-[300px] w-full" />
            ) : error && !records.length ? (
              <ErrorState error={error} title="Could not load experiment history" action={<Button size="sm" onClick={reload}>Retry</Button>} />
            ) : trend.length === 0 ? (
              <EmptyState icon={ChartSpline} title={`No ${SOURCE_LABEL[scope]} latency results yet`} className="h-[300px]"
                action={!synthetic ? <Button size="sm" variant="secondary" icon={ArrowRight} onClick={() => navigate('/lab')}>Run an experiment</Button> : undefined}>
                {synthetic
                  ? 'No synthetic previews have been run.'
                  : 'Latency appears here once an experiment produces a result on the QNX guest. Nothing is shown until real measurements exist.'}
              </EmptyState>
            ) : tableView ? (
              <div className="scroll-thin max-h-[300px] overflow-auto">
                <table className="w-full text-left text-[13px]">
                  <caption className="sr-only">Latency per experiment</caption>
                  <thead className="sticky top-0 bg-white/95 text-[12px] text-subtle">
                    <tr><th className="py-2 font-medium">#</th><th className="font-medium">Experiment</th><th className="font-medium">Load</th><th className="text-right font-medium">P50</th><th className="text-right font-medium">P99</th><th className="text-right font-medium">Deadline</th></tr>
                  </thead>
                  <tbody className="font-mono">
                    {trend.map((p) => (
                      <tr key={p.id} className="border-t border-plum/[0.06]">
                        <td className="py-2 text-muted">{p.label}</td>
                        <td className="font-sans text-plum">{p.name}{p.partial && <span className="ml-1.5 font-sans text-[11.5px] text-gold-800">partial</span>}</td>
                        <td className="font-sans text-muted">{PATTERN_LABEL[p.pattern]} · {fmtRate(p.rate)}</td>
                        <td className="text-right">{fmtUs(p.p50)}</td>
                        <td className="text-right">{fmtUs(p.p99)}</td>
                        <td className="text-right text-muted">{fmtUs(p.deadline_us)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="h-[300px]"><LatencyTrendChart data={trend} selectedId={focusId} onSelect={setSelectedId} /></div>
            )}
          </div>
        </Card>

        <ConnectivityPanel delay={stagger(4)} className="xl:col-span-4" />

        <div className="min-w-0 xl:col-span-8">
          <RecentExperimentsTable
            id="recent-experiments"
            items={records.slice(0, 6)}
            total={total}
            loading={loading}
            error={error}
            onRetry={reload}
            delay={stagger(5)}
          />
        </div>

        {/* ── Pulse delivery breakdown ───────────────────────────────────────── */}
        <Card surface="glass" className="flex flex-col xl:col-span-4" delay={stagger(6)} aria-label="Pulse delivery breakdown">
          <CardHeader
            eyebrow="03 — OUTCOMES"
            title="Pulse delivery"
            subtitle={focusRecord ? <>“{focusRecord.name}” · {fmtDateTime(focusRecord.created_at)}</> : 'Outcome of every attempted pulse'}
            action={focusRecord ? (
              <>
                {isPartialRecord(focusRecord) && <PartialBadge />}
                <DataSourceBadge source={focusRecord.data_source} compact />
              </>
            ) : undefined}
          />
          {!focusId ? (
            <EmptyState icon={PieIcon} title="No result to break down">
              Once a {SOURCE_LABEL[scope]} experiment produces a result, every attempted pulse is classified here.
            </EmptyState>
          ) : !focusMetrics ? (
            <div className="flex items-center gap-4"><Skeleton className="size-40 rounded-full" /><div className="flex-1 space-y-2"><Skeleton className="h-4" /><Skeleton className="h-4" /><Skeleton className="h-4" /></div></div>
          ) : focusMetrics.error || !focusMetrics.data ? (
            <ErrorState error={focusMetrics.error ?? 'No metrics'} title="Metrics unavailable" />
          ) : (
            <>
              <OutcomeDonut breakdown={outcomeBreakdown(focusMetrics.data.measured)} />
              <p className="mt-auto pt-4 text-[12px] leading-relaxed text-muted">
                {fmtCompact(focusMetrics.data.measured.attempted)} attempted pulses; categories do not overlap and sum to 100%.
                Deadline {fmtUs(focusMetrics.data.measured.deadline_threshold_us)}.
              </p>
              <Button size="sm" variant="ghost" icon={ArrowRight} className="mt-2 self-start" onClick={() => navigate(`/analytics?id=${focusMetrics.id}`)}>
                Full analysis
              </Button>
            </>
          )}
        </Card>
      </div>
    </>
  );
}

/** One reading in the vitals strip (div.relative keeps label and value together for assistive tech and tests). */
function Vital({ label, value, note, warn }: { label: string; value: number | null; note: string; warn?: boolean }) {
  return (
    <div className="relative min-w-0">
      <p className="text-[13px] font-medium text-muted">{label}</p>
      <p className={cx('numeral mt-1 text-[24px] leading-8 sm:text-[30px] sm:leading-9', warn ? 'text-gold-800' : 'text-plum')}><AnimatedFigure value={value} kind="int" /></p>
      <p className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-subtle">{note}</p>
    </div>
  );
}

/** Delivery ratio as a ring; empty track when there is no completed run. */
function DeliveryRing({ value }: { value: number | null }) {
  const reduce = useReducedMotion();
  const r = 24;
  const c = 2 * Math.PI * r;
  const v = value === null ? 0 : Math.max(0, Math.min(1, value));
  return (
    <svg viewBox="0 0 60 60" className="size-14 shrink-0 -rotate-90" aria-hidden>
      <circle cx="30" cy="30" r={r} fill="none" stroke="rgb(32 26 53 / 0.08)" strokeWidth="6" />
      <motion.circle
        cx="30" cy="30" r={r} fill="none" stroke="url(#ring-mint)" strokeWidth="6" strokeLinecap="round"
        strokeDasharray={c}
        initial={reduce ? false : { strokeDashoffset: c }}
        animate={{ strokeDashoffset: c * (1 - v) }}
        transition={{ duration: 1.1, ease: EASE_OUT, delay: 0.3 }}
      />
      <defs>
        <linearGradient id="ring-mint" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stopColor="#4fd6c2" /><stop offset="1" stopColor="#1fa391" /></linearGradient>
      </defs>
    </svg>
  );
}
