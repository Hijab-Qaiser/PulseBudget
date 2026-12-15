import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api/client';
import type { DataSource, ExperimentRecord, MetricsResponse, Pattern } from '../api/types';
import { Divider, Page, PageHeader } from '../components/layout/Page';
import { Card, CardHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { DataSourceBadge, PartialBadge } from '../components/ui/Badges';
import { Segmented } from '../components/ui/Controls';
import { MetricTile, StatStrip } from '../components/ui/MetricTile';
import { EmptyState, ErrorState, Notice, Skeleton } from '../components/ui/States';
import { LatencyTrendChart, SeriesLegend, type TrendPoint } from '../components/charts/LatencyTrendChart';
import { SERIES } from '../components/charts/chartTheme';
import { OutcomeDonut } from '../components/charts/OutcomeDonut';
import { BudgetSweep } from '../components/command/BudgetSweep';
import { ConnectivityPanel } from '../components/command/ConnectivityPanel';
import { AnimatedFigure } from '../components/motion/AnimatedNumber';
import { useLabSession } from '../context/LabSession';
import { RecentExperimentsTable } from '../components/command/RecentExperimentsTable';
import { useSystemStatus } from '../context/SystemStatus';
import { latestBudget } from '../lib/budget';
import { outcomeBreakdown } from '../lib/outcomes';
import { isCompleteMeasurement, isPartialRecord, METRIC_HELP, SOURCE_LABEL } from '../lib/experiments';
import { fmtCompact, fmtDateTime, fmtPct, fmtRate, fmtUs, PATTERN_LABEL } from '../lib/format';
import { cx } from '../lib/cx';

type PatternFilter = 'all' | Pattern;
type TrendView = 'chart' | 'table';

export function CommandCentre() {
  const navigate = useNavigate();
  const { health, qnxLevel } = useSystemStatus();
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
  const [trendView, setTrendView] = useState<TrendView>('chart');
  const [metrics, setMetrics] = useState<{ id: string; data: MetricsResponse | null; error: ApiError | null } | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [sweepOpen, setSweepOpen] = useState(false);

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

  const sum = (pick: (r: ExperimentRecord) => number | null | undefined) =>
    completeRuns.length ? completeRuns.reduce((a, r) => a + (pick(r) ?? 0), 0) : null;
  const sendFailures = sum((r) => r.summary?.send_failed);
  const violations = sum((r) => r.summary?.deadline_violations);
  const synthetic = scope === 'synthetic';
  const budget = useMemo(() => latestBudget(records.filter((r) => r.data_source === 'qnx_native_engine')), [records]);
  const runsNote = completeRuns.length
    ? `${completeRuns.length} completed run${completeRuns.length === 1 ? '' : 's'}${partialRuns.length ? ` · ${partialRuns.length} partial excluded` : ''}`
    : 'no completed runs yet';

  const p99 = latest?.summary?.latency_p99_us ?? null;
  const deadline = latest?.config.deadline_us ?? null;
  const headroom = p99 !== null && deadline ? p99 / deadline : null;
  const delivery = latest?.summary?.delivery_ratio ?? null;
  const liveDuration = session.runId ? records.find((r) => r.id === session.runId)?.config.duration_ms ?? null : null;
  const livePct = liveProgress && liveDuration ? Math.min(1, liveProgress.elapsed_ms / liveDuration) : null;

  const stat = 'relative min-w-0 bg-card px-5 py-4';
  const statLabel = 'truncate text-[13.5px] text-muted';
  const statValue = 'mt-1 text-[22px] leading-8 font-semibold tracking-[-0.01em]';
  const statNote = 'mt-0.5 line-clamp-2 text-[13px] leading-snug text-muted';
  const th = 'sticky top-0 border-b border-line bg-card py-2 text-[13px] font-medium text-strong';

  return (
    <Page fit>
      <PageHeader title="Command Centre">
        {liveRun && (
          <>
            <button type="button" onClick={() => navigate('/lab')} className="text-[14px] font-medium text-strong transition-colors hover:text-accent" title="Open the running experiment">
              Experiment running{livePct !== null && <> · <AnimatedFigure value={livePct} kind="pct" unitClassName="!ml-0 !text-[1em] !text-current" /></>}
            </button>
            <Divider />
          </>
        )}
        <Segmented<DataSource>
          label="Data source shown in metrics and charts"
          value={scope}
          onChange={(v) => { setScope(v); setSelectedId(null); }}
          options={[
            { value: 'qnx_native_engine', label: <>Real QNX <span className="font-normal text-quiet">{counts.qnx}</span></>, title: 'Measurements from the native engine on the QNX guest' },
            { value: 'synthetic', label: <>Synthetic <span className="font-normal text-quiet">{counts.synthetic}</span></>, title: 'Simulated offline previews: not QNX data' },
          ]}
        />
        <Divider />
        <Button variant="secondary" onClick={() => setSweepOpen(true)}>Find pulse budget</Button>
        <Button variant="primary" onClick={() => navigate('/lab')}>New experiment</Button>
      </PageHeader>

      {synthetic && (
        <Notice title="Showing synthetic previews">
          Metrics and charts below show <strong>simulated previews</strong> generated offline. They are not QNX measurements and say nothing about real QNX performance.
        </Notice>
      )}

      {/* Vitals: one surface cut into five readings. Each div.relative keeps label and value together for assistive tech and tests. */}
      <StatStrip aria-label="Vitals" className="shrink-0 grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
        {/* The reading that matters most gets the room: P99 against its deadline. */}
        <div data-row className={cx(stat, 'col-span-2')} title="99th-percentile latency of the latest completed run, timed inside the guest">
          <p className={statLabel}>P99 latency</p>
          <div className="mt-1 flex items-end justify-between gap-4">
            <p className={cx('text-[28px] leading-9 font-semibold tracking-[-0.02em]', headroom !== null && headroom > 1 ? 'text-warn' : 'text-strong')}>
              {loading ? <Skeleton className="my-1 h-7 w-24" /> : <AnimatedFigure value={p99} kind="us" />}
            </p>
            {latest && <p className="pb-1 text-[13px] text-muted">{fmtPct(headroom, 0)} of the {fmtUs(deadline)} deadline</p>}
          </div>
          {latest ? (
            <div className="mt-2 h-[3px] overflow-hidden rounded-full bg-line" role="img" aria-label={`P99 is ${fmtPct(headroom, 0)} of the deadline`}>
              <div className={cx('h-full origin-left rounded-full transition-transform duration-[440ms] ease-[cubic-bezier(.4,0,.2,1)]', headroom !== null && headroom > 1 ? 'bg-warn' : 'bg-strong')} style={{ transform: `scaleX(${Math.min(1, headroom ?? 0)})` }} />
            </div>
          ) : !loading && <p className={statNote}>{runsNote}</p>}
        </div>
        <div data-row className={stat} title={`${METRIC_HELP.delivered} ${METRIC_HELP.endToEnd}`}>
          <p className={statLabel}>Delivered · of accepted</p>
          <p className={cx(statValue, 'text-strong')}><AnimatedFigure value={delivery} kind="pct2" /></p>
          <p className={statNote}>{latest?.summary ? <>{fmtCompact(latest.summary.received)} of {fmtCompact(latest.summary.sent_ok)} sent OK</> : runsNote}</p>
        </div>
        <div data-row className={stat} title="The highest pulse rate at which every pulse arrived and P99 met the deadline, from the latest sweep of real runs">
          <p className={statLabel}>Pulse budget</p>
          <p className={cx(statValue, 'text-strong')}>{budget ? (budget.rate !== null ? fmtRate(budget.rate) : 'Below 1K p/s') : '—'}</p>
          <p className={statNote}>
            {budget
              ? budget.failedAt !== null ? <>missed at {fmtRate(budget.failedAt)} · {fmtDateTime(budget.measuredAt)}</> : <>every rate passed · {fmtDateTime(budget.measuredAt)}</>
              : <button type="button" className="font-medium text-accent hover:underline" onClick={() => setSweepOpen(true)}>Not measured yet · find it</button>}
          </p>
        </div>
        <Vital label="Pulse send failures" value={sendFailures} note={runsNote} warn={!!sendFailures} />
        <Vital label="Deadline violations" value={violations} note={runsNote} warn={!!violations} />
      </StatStrip>

      {/* One main area: latency and the run list on the left, the picked run and the link on the right. */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] xl:grid-rows-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <Card className="flex min-h-[320px] flex-col xl:min-h-0" aria-label="Latency by experiment">
          <CardHeader
            title="Latency per experiment"
            action={
              <>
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
                <Divider className="mx-1" />
                <Segmented<TrendView>
                  label="Show latency as"
                  size="sm"
                  value={trendView}
                  onChange={setTrendView}
                  options={[{ value: 'chart', label: 'Chart' }, { value: 'table', label: 'Table' }]}
                />
              </>
            }
          />
          <div className="relative min-h-0 flex-1">
            {loading ? (
              <Skeleton className="h-full min-h-[200px] w-full" />
            ) : error && !records.length ? (
              <ErrorState error={error} title="Could not load experiment history" action={<Button size="sm" onClick={reload}>Retry</Button>} />
            ) : trend.length === 0 ? (
              <EmptyState title={`No ${SOURCE_LABEL[scope]} latency results yet`} className="h-full"
                action={!synthetic ? <Button size="sm" variant="secondary" onClick={() => navigate('/lab')}>Run an experiment</Button> : undefined} />
            ) : trendView === 'table' ? (
              <div className="scroll-thin absolute inset-0 overflow-auto">
                <table className="w-full border-separate border-spacing-0 text-left text-[13.5px]">
                  <caption className="sr-only">Latency per experiment</caption>
                  <thead>
                    <tr>
                      <th className={th}>#</th><th className={th}>Experiment</th><th className={th}>Load</th>
                      <th className={cx(th, 'text-right')}>P50</th><th className={cx(th, 'text-right')}>P99</th><th className={cx(th, 'text-right')}>Deadline</th>
                    </tr>
                  </thead>
                  <tbody className="tabular [&_td]:border-b [&_td]:border-line [&_td]:py-2 [&_tr:last-child_td]:border-b-0">
                    {trend.map((p) => (
                      <tr key={p.id}>
                        <td className="text-muted">{p.label}</td>
                        <td className="text-strong">{p.name}{p.partial && <span className="ml-2 text-[13px] text-warn">partial</span>}</td>
                        <td className="text-muted">{PATTERN_LABEL[p.pattern]} · {fmtRate(p.rate)}</td>
                        <td className="text-right text-ink">{fmtUs(p.p50)}</td>
                        <td className="text-right text-ink">{fmtUs(p.p99)}</td>
                        <td className="text-right text-muted">{fmtUs(p.deadline_us)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="absolute inset-0 flex flex-col">
                <SeriesLegend className="mb-1 justify-end" items={[
                  { label: 'P99 latency', color: SERIES.p99 },
                  { label: 'P50 latency', color: SERIES.p50 },
                  { label: 'Partial result', color: 'var(--quiet)', kind: 'hollow' },
                ]} />
                <div className="min-h-0 flex-1"><LatencyTrendChart data={trend} selectedId={focusId} onSelect={setSelectedId} /></div>
              </div>
            )}
          </div>
        </Card>

        <Card className="flex min-h-0 flex-col" aria-label="Pulse delivery breakdown">
          <CardHeader
            title="Pulse delivery"
            subtitle={focusRecord ? focusRecord.name : undefined}
            action={focusRecord ? (
              <>
                {isPartialRecord(focusRecord) && <PartialBadge />}
                <DataSourceBadge source={focusRecord.data_source} compact />
                <Button size="sm" variant="ghost" className="-mr-2" onClick={() => navigate(`/analytics?id=${focusRecord.id}`)}>Full analysis</Button>
              </>
            ) : undefined}
          />
          {!focusId ? (
            <EmptyState title="No result to break down" className="flex-1" />
          ) : !focusMetrics ? (
            <div className="flex items-center gap-4"><Skeleton className="size-28 rounded-full" /><div className="flex-1 space-y-2"><Skeleton className="h-4" /><Skeleton className="h-4" /><Skeleton className="h-4" /></div></div>
          ) : focusMetrics.error || !focusMetrics.data ? (
            <ErrorState error={focusMetrics.error ?? 'No metrics'} title="Metrics unavailable" />
          ) : (
            <>
              <div className="scroll-thin scroll-fade min-h-0 flex-1 overflow-y-auto">
                <OutcomeDonut size={104} breakdown={outcomeBreakdown(focusMetrics.data.measured)} />
              </div>
            </>
          )}
        </Card>

        <RecentExperimentsTable
          id="recent-experiments"
          className="min-h-[260px] xl:min-h-0"
          items={records.slice(0, 8)}
          total={total}
          loading={loading}
          error={error}
          onRetry={reload}
        />

        <ConnectivityPanel className="min-h-[260px] xl:min-h-0" />
      </div>

      <BudgetSweep
        open={sweepOpen}
        onClose={() => setSweepOpen(false)}
        onChanged={reload}
        canRun={qnxLevel === 'connected'}
        blockedReason={qnxLevel === 'connected' ? undefined : 'A sweep needs a verified QNX connection.'}
      />
    </Page>
  );
}

/** One reading in the vitals strip. */
function Vital({ label, value, note, warn }: { label: string; value: number | null; note: string; warn?: boolean }) {
  return <MetricTile label={label} figure={{ value, kind: 'int' }} sub={note} tone={warn ? 'warn' : 'plain'} />;
}
