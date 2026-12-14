import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  BarChart3, BrainCircuit, ChevronDown, FlaskConical, GitCompareArrows, TriangleExclamationPoint,
} from 'lucide-react';
import { api, ApiError } from '../api/client';
import type { AdvisorReport, ComparisonReport, ExperimentConfig, MetricDelta, MetricsResponse } from '../api/types';
import { deltaText, VERDICT } from '../lib/compare';
import { endToEndRatio, isPartialRecord, METRIC_HELP, SOURCE_LABEL, STATUS_LABEL } from '../lib/experiments';
import { PartialResultNotice } from '../components/ui/PartialResultNotice';
import { fmtDateTime, fmtInt, fmtMs, fmtPct, fmtRate, fmtUs, shortId, type FigureKind } from '../lib/format';
import { outcomeBreakdown } from '../lib/outcomes';
import { stagger } from '../lib/motion';
import { cx } from '../lib/cx';
import { TopBar } from '../components/layout/TopBar';
import { Card, CardHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { DataSourceBadge, PartialBadge, StatusBadge } from '../components/ui/Badges';
import { EmptyState, ErrorState, Notice, SkeletonRows } from '../components/ui/States';
import { AnimatedFigure } from '../components/motion/AnimatedNumber';
import { OutcomeDonut } from '../components/charts/OutcomeDonut';
import { LatencyHistogram } from '../components/analytics/LatencyHistogram';
import { PercentileLadder } from '../components/analytics/PercentileLadder';
import { AdvisorPanel } from '../components/analytics/AdvisorPanel';
import { ReportMenu } from '../components/analytics/ReportMenu';
import { DeadlineCard } from '../components/analytics/DeadlineCard';
import { IntervalTimeline } from '../components/analytics/IntervalTimeline';
import { ComparisonWorkspace } from '../components/analytics/ComparisonWorkspace';
import type { LabLocationState } from './ExperimentLab';

interface Keyed<T> { key: string; data: T | null; error: ApiError | null }
const asApiError = (e: unknown) => (e instanceof ApiError ? e : new ApiError(0, 'unknown', String(e)));
const isAbort = (e: unknown) => (e as Error)?.name === 'AbortError';

/** Loads one keyed resource; stale responses never overwrite a newer key. */
function useKeyed<T>(key: string | null, load: (signal: AbortSignal) => Promise<T>) {
  const [state, setState] = useState<Keyed<T> | null>(null);
  useEffect(() => {
    if (!key) return undefined;
    const ctrl = new AbortController();
    load(ctrl.signal).then(
      (data) => setState({ key, data, error: null }),
      (e: unknown) => { if (!isAbort(e)) setState({ key, data: null, error: asApiError(e) }); },
    );
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `load` is derived from `key`
  }, [key]);
  const current = state && state.key === key ? state : null;
  return { data: current?.data ?? null, error: current?.error ?? null, loading: !!key && !current };
}

export function Analytics() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const idParam = params.get('id');
  const compareParam = params.get('compare');
  const initialCandidates = useMemo(() => (compareParam ? compareParam.split(',').filter(Boolean) : []), [compareParam]);

  // --- experiment list -------------------------------------------------------
  const [listToken, setListToken] = useState(0);
  const list = useKeyed(`list-${listToken}`, (signal) => api.listExperiments({ limit: 500 }, signal));
  const runs = useMemo(() => (list.data?.items ?? []).filter((r) => r.has_result), [list.data]);
  const fallback = runs.find((r) => r.status === 'completed') ?? runs[0] ?? null;
  const selected = (idParam ? runs.find((r) => r.id === idParam) : null) ?? (idParam ? null : fallback);
  const id = selected?.id ?? null;

  // --- metrics & advisor -------------------------------------------------------
  const metrics = useKeyed<MetricsResponse>(id, (signal) => api.metrics(id!, signal));
  const advisor = useKeyed<AdvisorReport>(id, (signal) => api.advisor(id!, signal));

  // --- KPI deltas against an explicitly chosen reference run -----------------------
  const [refChoice, setRefChoice] = useState<{ for: string; ref: string } | null>(null);
  const refId = refChoice && refChoice.for === id ? refChoice.ref : '';
  const refKey = id && refId ? `${refId}>${id}` : null;
  const refCompare = useKeyed<ComparisonReport>(refKey, (signal) => api.compare({ baseline_id: refId, candidate_ids: [id!], tolerance_pct: 5 }, signal));
  const refComparison = refCompare.data?.comparisons[0] ?? null;
  const refRecord = runs.find((r) => r.id === refId) ?? null;
  const refOptions = selected ? runs.filter((r) => r.id !== selected.id && r.data_source === selected.data_source) : [];
  const deltaFor = (metric: string): MetricDelta | null => refComparison?.metrics.find((m) => m.metric === metric) ?? null;

  const [compareOpen, setCompareOpen] = useState(initialCandidates.length > 0);
  const openCompare = () => {
    setCompareOpen(true);
    requestAnimationFrame(() => document.getElementById('compare')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }));
  };

  // Arriving from the Vault with runs to compare: bring the workspace into view once.
  const scrolled = useRef(false);
  useEffect(() => {
    if (scrolled.current || !initialCandidates.length || !metrics.data) return;
    scrolled.current = true;
    requestAnimationFrame(() => document.getElementById('compare')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }));
  }, [initialCandidates.length, metrics.data]);

  const selectRun = (next: string) => setParams({ id: next });
  const applySuggestion = (config: Partial<ExperimentConfig>) =>
    navigate('/lab', { state: { suggestion: { config, fromName: selected?.name } } satisfies LabLocationState });

  const m = metrics.data?.measured;
  const partial = selected ? isPartialRecord(selected) : false;
  const hypervisorNote = metrics.data?.limitations.find((l) => /qemu|hypervisor|virtualis/i.test(l));

  return (
    <>
      <TopBar
        eyebrow="03 — ANALYSIS"
        title="Intelligence & Analytics"
        description="Latency distribution, delivery, deadlines and comparisons for one measured run."
        dataSource={selected ? <DataSourceBadge source={selected.data_source} /> : undefined}
        action={
          selected ? (
            <>
              <Button variant="secondary" icon={GitCompareArrows} onClick={openCompare}>Compare</Button>
              <ReportMenu experimentId={selected.id} hasResult={selected.has_result} size="md" />
            </>
          ) : undefined
        }
      />

      {list.loading ? (
        <Card><SkeletonRows rows={6} /></Card>
      ) : list.error ? (
        <ErrorState error={list.error} title="Could not load experiments" action={<Button size="sm" onClick={() => setListToken((n) => n + 1)}>Retry</Button>} />
      ) : runs.length === 0 ? (
        <Card>
          <EmptyState icon={BarChart3} title="No measured runs yet" action={<Link to="/lab"><Button variant="primary" icon={FlaskConical}>Open Experiment Lab</Button></Link>}>
            Analytics appear once an experiment returns engine results. Nothing is shown until there is real data to analyse.
          </EmptyState>
        </Card>
      ) : !selected ? (
        <ErrorState error={`No experiment with results matches id ${idParam}.`} title="Experiment not found" action={<Button size="sm" onClick={() => setParams({})}>Show latest run</Button>} />
      ) : (
        <div className="space-y-4 lg:space-y-6">
          {/* Selector bar --------------------------------------------------------- */}
          <Card surface="glass" delay={stagger(0)} className="sm:py-5" aria-label="Experiment selection">
            <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
              <label className="min-w-[240px] flex-[2] text-[12px] font-medium text-muted">
                Experiment
                <SelectBox value={selected.id} onChange={selectRun}>
                  <optgroup label="Completed runs">
                    {runs.filter((r) => !isPartialRecord(r)).map((r) => <option key={r.id} value={r.id}>{r.name} · {shortId(r.id)} · {SOURCE_LABEL[r.data_source]}</option>)}
                  </optgroup>
                  {runs.some(isPartialRecord) && (
                    <optgroup label="Partial results (stopped early)">
                      {runs.filter(isPartialRecord).map((r) => <option key={r.id} value={r.id}>{r.name} · {shortId(r.id)} · {STATUS_LABEL[r.status]} · partial</option>)}
                    </optgroup>
                  )}
                </SelectBox>
              </label>
              <label className="min-w-[200px] flex-1 text-[12px] font-medium text-muted">
                Show deltas vs
                <SelectBox value={refId} onChange={(v) => setRefChoice(v ? { for: selected.id, ref: v } : null)} disabled={refOptions.length === 0}>
                  <option value="">No reference (absolute values)</option>
                  {refOptions.map((r) => <option key={r.id} value={r.id}>{r.name} · {shortId(r.id)}{isPartialRecord(r) ? ' · partial' : ''}</option>)}
                </SelectBox>
              </label>
              <div className="flex flex-wrap items-center gap-2 pb-1">
                <StatusBadge status={selected.status} />
                {partial && <PartialBadge />}
                <span className="text-[12.5px] text-muted">
                  {fmtRate(selected.config.rate)} · <span className="capitalize">{selected.config.pattern}</span> · {fmtMs(selected.config.duration_ms)} · {fmtDateTime(selected.finished_at ?? selected.created_at)}
                </span>
              </div>
            </div>
            {refKey && (
              <div className="mt-3 text-[12.5px]">
                {refCompare.loading ? <span className="text-muted">Computing deltas…</span>
                  : refCompare.error ? <span className="text-rose-700">Deltas unavailable: {refCompare.error.message}</span>
                  : refComparison && !refComparison.directly_comparable ? (
                    <span className="flex items-start gap-1.5 text-gold-800">
                      <TriangleExclamationPoint className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                      Deltas hidden: the backend reports these runs are not directly comparable ({refComparison.warnings[0] ?? 'see comparison'}).
                    </span>
                  ) : refComparison ? (
                    <div className="text-muted">
                      Deltas are this run vs “{refRecord?.name}” as computed by the backend, ±5% treated as unchanged.
                      {refComparison.warnings.length > 0 && (
                        <ul className="mt-1.5 space-y-0.5">
                          {refComparison.warnings.map((w) => (
                            <li key={w} className="flex items-start gap-1.5 text-gold-800"><TriangleExclamationPoint className="mt-0.5 size-3.5 shrink-0" aria-hidden />{w}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ) : null}
              </div>
            )}
          </Card>

          {partial && <PartialResultNotice record={selected} />}
          {selected.data_source === 'synthetic' && (
            <Notice title="Synthetic preview">These values were simulated without a QNX target. They are not measurements.</Notice>
          )}

          {metrics.loading ? (
            <Card><SkeletonRows rows={8} /></Card>
          ) : metrics.error || !metrics.data || !m ? (
            <ErrorState error={metrics.error ?? 'Metrics unavailable'} title="Could not load metrics" />
          ) : (
            <>
              {/* Measurement strip --------------------------------------------- */}
              <Card as="section" surface="glass" flush delay={stagger(1)} aria-label="Key measurements" className="overflow-hidden">
                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-[1.5fr_repeat(6,minmax(0,1fr))]">
                  {([
                    { label: 'P99 latency', metric: 'latency_p99_us', value: m.latency_us.p99, kind: 'us', featured: true, sub: m.deadline_threshold_us ? `deadline ${fmtUs(m.deadline_threshold_us)}` : undefined },
                    { label: 'P50 latency', metric: 'latency_p50_us', value: m.latency_us.p50, kind: 'us' },
                    { label: 'P95 latency', metric: 'latency_p95_us', value: m.latency_us.p95, kind: 'us' },
                    { label: 'Max latency', metric: 'latency_max_us', value: m.latency_us.max, kind: 'us' },
                    { label: 'Send rate · active', metric: 'send_rate', value: m.send_rate, kind: 'rate', sub: `target ${fmtRate(m.target_average_rate)}`, note: `overall ${metrics.data.derived.overall_send_rate != null ? fmtRate(metrics.data.derived.overall_send_rate) : 'n/a · ended early'}`, help: `${METRIC_HELP.activeRate} ${METRIC_HELP.overallRate}` },
                    { label: 'Delivered · accepted', metric: 'delivery_ratio', value: metrics.data.derived.delivery_ratio, kind: 'pct2', sub: `${fmtInt(m.received)} of ${fmtInt(m.sent_ok)} sent OK`, note: `end-to-end ${fmtPct(endToEndRatio({ end_to_end_ratio: metrics.data.derived.end_to_end_ratio, received: m.received, attempted: m.attempted }), 2)} of attempted`, help: `${METRIC_HELP.delivered} ${METRIC_HELP.endToEnd}` },
                    { label: 'Deadline miss rate', metric: 'deadline_violation_ratio', value: metrics.data.derived.deadline_violation_ratio, kind: 'pct2', sub: `${fmtInt(m.deadline_violations)} late`, warn: m.deadline_violations > 0 },
                  ] as const).map((k) => (
                    <Measure
                      key={k.metric}
                      label={k.label}
                      value={k.value}
                      kind={k.kind}
                      featured={'featured' in k}
                      warn={'warn' in k && k.warn}
                      sub={'sub' in k ? k.sub : undefined}
                      note={'note' in k ? k.note : undefined}
                      help={'help' in k ? k.help : undefined}
                      delta={refComparison?.directly_comparable ? <DeltaChip d={deltaFor(k.metric)} /> : undefined}
                    />
                  ))}
                </div>
              </Card>

              {/* Distribution + outcomes ------------------------------------------- */}
              <div className="grid grid-cols-1 gap-4 lg:gap-6 xl:grid-cols-12">
                <Card className="min-w-0 xl:col-span-8" delay={stagger(2)} aria-label="Latency histogram">
                  <CardHeader eyebrow="DISTRIBUTION" title="Where every pulse landed" subtitle="Engine histogram (log₂ buckets) with percentile markers" />
                  <LatencyHistogram metrics={metrics.data} />
                </Card>
                <Card surface="glass" className="min-w-0 xl:col-span-4" delay={stagger(3)} aria-label="Pulse delivery">
                  <CardHeader eyebrow="OUTCOMES" title="Pulse delivery" subtitle="Every attempted pulse lands in exactly one outcome" />
                  <OutcomeDonut breakdown={outcomeBreakdown(m)} />
                </Card>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:gap-6 xl:grid-cols-12">
                <Card className="min-w-0 xl:col-span-7" delay={stagger(3)} aria-label="Percentile analysis">
                  <CardHeader eyebrow="PERCENTILES" title="Percentile analysis" subtitle={`${fmtInt(m.latency_us.count)} latency samples · send → receive, measured in the guest`} />
                  <PercentileLadder latency={m.latency_us} deadlineUs={m.deadline_threshold_us} />
                </Card>
                <Card surface="glass" className="min-w-0 xl:col-span-5" delay={stagger(4)} aria-label="Deadline analysis">
                  <CardHeader eyebrow="DEADLINE" title="Deadline analysis" subtitle={`Threshold ${fmtUs(m.deadline_threshold_us)} per pulse`} />
                  <DeadlineCard metrics={metrics.data} />
                </Card>
              </div>

              {metrics.data.intervals.length > 0 && (
                <Card delay={stagger(5)} aria-label="Latency per interval">
                  <CardHeader
                    eyebrow="TIMELINE"
                    title="Latency per interval"
                    subtitle="Recorded by the engine for each window of the run; not a continuous trace"
                  />
                  <IntervalTimeline intervals={metrics.data.intervals} intervalMs={selected.config.interval_ms} deadlineUs={m.deadline_threshold_us} />
                </Card>
              )}
            </>
          )}

          {/* Advisor ------------------------------------------------------------- */}
          <AdvisorPanel
            advisor={advisor.data}
            loading={advisor.loading}
            error={advisor.error}
            onApply={applySuggestion}
            applyLabel="Open in Lab with this configuration"
          />

          {/* Comparison workspace ------------------------------------------------- */}
          <Card id="compare" className="scroll-mt-6" delay={stagger(6)} aria-label="Comparison workspace">
            <CardHeader
              eyebrow="COMPARE"
              title="Comparison workspace"
              subtitle="Deltas, verdicts and configuration differences computed by the backend (POST /api/compare)"
              action={
                <Button size="sm" variant={compareOpen ? 'ghost' : 'secondary'} icon={ChevronDown} aria-expanded={compareOpen} onClick={() => setCompareOpen((v) => !v)}
                  className={cx('[&>svg]:transition-transform', compareOpen && '[&>svg]:rotate-180')}>
                  {compareOpen ? 'Hide' : 'Open'}
                </Button>
              }
            />
            {compareOpen ? (
              <ComparisonWorkspace key={selected.id} baseline={selected} pool={list.data?.items ?? []} initialCandidates={initialCandidates} />
            ) : (
              <p className="text-[13px] text-muted">Compare “{selected.name}” with up to 10 other runs from the same data source.</p>
            )}
          </Card>

          {/* Technical details -------------------------------------------------- */}
          {metrics.data && (
            <Card delay={stagger(7)} aria-label="Technical details">
              <CardHeader eyebrow="PROVENANCE" title="Technical details" subtitle="Environment, estimates and limitations reported with this result" />
              {hypervisorNote && (
                <Notice tone="sky" icon={BrainCircuit} className="mb-4" title="Virtualised environment">{hypervisorNote}</Notice>
              )}
              <div className="divide-y divide-line-soft rounded-tile border border-line">
                <Details title="Environment" count={Object.keys(metrics.data.environment).length}>
                  <dl className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
                    {Object.entries(metrics.data.environment).map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-3 border-b border-line-soft py-1">
                        <dt className="font-mono text-[12px] text-muted">{k}</dt>
                        <dd className="truncate font-mono text-[12px] text-plum" title={String(v)}>{typeof v === 'object' ? JSON.stringify(v) : String(v)}</dd>
                      </div>
                    ))}
                  </dl>
                </Details>
                <Details title="Limitations" count={metrics.data.limitations.length}>
                  <ul className="list-disc space-y-1 pl-5 text-[13px] leading-relaxed text-plum/85">{metrics.data.limitations.map((l) => <li key={l}>{l}</li>)}</ul>
                </Details>
                <Details title="Warnings" count={metrics.data.warnings.length}>
                  {metrics.data.warnings.length
                    ? <ul className="list-disc space-y-1 pl-5 text-[13px] text-gold-800">{metrics.data.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
                    : <p className="text-[13px] text-muted">No warnings were reported for this run.</p>}
                </Details>
                <Details title="Estimates (not measured)" count={metrics.data.estimates.notes.length}>
                  <dl className="mb-2 grid gap-1.5 text-[13px] sm:grid-cols-2">
                    <div className="flex justify-between gap-3"><dt className="text-muted">Receiver utilisation</dt><dd className="font-mono">{fmtPct(metrics.data.estimates.receiver_utilization_estimate)}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-muted">Receiver capacity</dt><dd className="font-mono">{fmtRate(metrics.data.estimates.receiver_capacity_estimate_pps)}</dd></div>
                  </dl>
                  <ul className="list-disc space-y-1 pl-5 text-[12.5px] text-muted">{metrics.data.estimates.notes.map((n) => <li key={n}>{n}</li>)}</ul>
                </Details>
                <Details title="Send & receive errors" count={(m?.send_errors.length ?? 0) + (m?.receive_errors.length ?? 0)}>
                  {m && (m.send_errors.length || m.receive_errors.length) ? (
                    <ul className="space-y-1 font-mono text-[12.5px]">
                      {[...m.send_errors.map((e) => ({ ...e, dir: 'send' })), ...m.receive_errors.map((e) => ({ ...e, dir: 'receive' }))].map((e) => (
                        <li key={`${e.dir}-${e.errno}`}>{e.dir} · {e.name} ({e.errno}) × {fmtInt(e.count)}</li>
                      ))}
                    </ul>
                  ) : <p className="text-[13px] text-muted">No send or receive errors were recorded.</p>}
                </Details>
              </div>
            </Card>
          )}
        </div>
      )}
    </>
  );
}

function SelectBox({ value, onChange, disabled, children }: { value: string; onChange: (v: string) => void; disabled?: boolean; children: ReactNode }) {
  return (
    <span className="relative mt-1 block">
      <select
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 w-full appearance-none truncate rounded-xl border border-line bg-card pr-9 pl-3 text-[13.5px] font-medium text-plum shadow-card transition-colors hover:border-plum/20 focus:border-rose/40 focus:ring-2 focus:ring-rose/15 focus:outline-none disabled:opacity-60"
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-subtle" aria-hidden />
    </span>
  );
}

/** One reading in the measurement strip (div.relative keeps label and value together). */
function Measure({ label, value, kind, sub, note, help, delta, featured, warn }: {
  label: string;
  value: number | null | undefined;
  kind: FigureKind;
  sub?: string;
  /** A second caption line, for a companion figure that must stay visible. */
  note?: string;
  /** Full definition, shown as a tooltip. */
  help?: string;
  delta?: ReactNode;
  featured?: boolean;
  warn?: boolean;
}) {
  return (
    <div
      title={help}
      className={cx(
        'relative min-w-0 border-plum/[0.07] px-5 py-5 sm:px-6 [&:not(:first-child)]:border-l',
        featured && 'col-span-2 border-b bg-[radial-gradient(120%_120%_at_0%_0%,rgb(255_214_224/0.75),transparent_60%)] sm:col-span-3 xl:col-span-1 xl:border-b-0',
      )}
    >
      <p className={cx('text-[12.5px] font-medium', featured ? 'text-rose-700' : 'text-muted')}>{label}</p>
      <p className={cx('numeral mt-1.5', featured ? 'text-[44px] leading-[48px]' : 'text-[24px] leading-8', warn ? 'text-gold-800' : 'text-plum')}>
        <AnimatedFigure value={value} kind={kind} />
      </p>
      {sub && <p className="mt-0.5 truncate text-[12px] text-subtle">{sub}</p>}
      {note && <p className="truncate text-[12px] text-subtle">{note}</p>}
      {delta && <div className="mt-2">{delta}</div>}
    </div>
  );
}

function DeltaChip({ d }: { d: MetricDelta | null }) {
  if (!d) return null;
  const v = VERDICT[d.verdict];
  const pct = deltaText(d);
  return (
    <span className={cx('inline-flex h-5 items-center gap-1 rounded-full px-1.5 text-[11px] font-semibold ring-1 ring-inset', v.cls)} title={d.note ?? `${v.label} vs reference`}>
      {pct ?? v.label}<span className="font-normal opacity-75">vs ref</span>
    </span>
  );
}

function Details({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-[13.5px] font-medium text-plum hover:bg-plum/[0.02] [&::-webkit-details-marker]:hidden">
        <span>{title} <span className="tabular ml-1 text-[12px] font-normal text-subtle">{count}</span></span>
        <ChevronDown className="size-4 text-subtle transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="px-4 pt-1 pb-4">{children}</div>
    </details>
  );
}
