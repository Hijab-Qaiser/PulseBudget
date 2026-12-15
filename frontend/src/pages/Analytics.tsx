import { useLayoutEffect, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { api, ApiError } from '../api/client';
import type { AdvisorReport, ComparisonReport, ExperimentConfig, MetricDelta, MetricsResponse } from '../api/types';
import { deltaText, VERDICT } from '../lib/compare';
import { endToEndRatio, isPartialRecord, METRIC_HELP, SOURCE_LABEL, STATUS_LABEL } from '../lib/experiments';
import { PartialResultNotice } from '../components/ui/PartialResultNotice';
import { fmtDateTime, fmtInt, fmtMs, fmtPct, fmtRate, fmtUs, shortId } from '../lib/format';
import { outcomeBreakdown } from '../lib/outcomes';
import { choreo, leave, MK } from '../motion/kit';
import { still } from '../motion/presence';
import { cx } from '../lib/cx';
import { Divider, Page, PageHeader } from '../components/layout/Page';
import { Card, CardHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { DataSourceBadge, PartialBadge, StatusBadge } from '../components/ui/Badges';
import { EmptyState, ErrorState, Notice, SkeletonRows } from '../components/ui/States';
import { Listbox, type ListOption } from '../components/ui/Listbox';
import { MetricTile, StatStrip } from '../components/ui/MetricTile';
import { Dialog } from '../components/ui/Overlay';
import { OutcomeDonut } from '../components/charts/OutcomeDonut';
import { LatencyHistogram } from '../components/analytics/LatencyHistogram';
import { PercentileLadder } from '../components/analytics/PercentileLadder';
import { AdvisorPanel } from '../components/analytics/AdvisorPanel';
import { ReportMenu } from '../components/analytics/ReportMenu';
import { DeadlineCard } from '../components/analytics/DeadlineCard';
import { IntervalTimeline } from '../components/analytics/IntervalTimeline';
import { ComparisonWorkspace } from '../components/analytics/ComparisonWorkspace';
import { VERDICT_INK } from '../components/analytics/verdictInk';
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

  // Arriving from the Vault with runs to compare: the workspace window is already open.
  const [compareOpen, setCompareOpen] = useState(initialCandidates.length > 0);

  // --- motion ------------------------------------------------------------------
  // Switching run is never a bare swap: the panels on screen leave first and
  // quickly, then the new run's panels arrive by the helmet rule (shells, then
  // headings, then rows) once its measurements have committed.
  const stage = useRef<HTMLDivElement>(null);
  const selectRun = (next: string) => {
    if (next === id) return;
    const shells = stage.current?.querySelectorAll('[data-shell]');
    if (!shells?.length || still()) { setParams({ id: next }); return; }
    void leave(shells).then(() => setParams({ id: next }));
  };
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el || !metrics.data || still()) return;
    choreo(el.querySelectorAll('[data-shell]'), el.querySelectorAll('[data-head]'), el.querySelectorAll('[data-row]'));
  }, [metrics.data]);

  const applySuggestion = (config: Partial<ExperimentConfig>) =>
    navigate('/lab', { state: { suggestion: { config, fromName: selected?.name } } satisfies LabLocationState });

  const m = metrics.data?.measured;
  const partial = selected ? isPartialRecord(selected) : false;
  const hypervisorNote = metrics.data?.limitations.find((l) => /qemu|hypervisor|virtualis/i.test(l));

  const runOptions: ListOption<string>[] = [
    ...runs.filter((r) => !isPartialRecord(r)).map((r) => ({ value: r.id, label: r.name, group: 'Completed runs', hint: `${shortId(r.id)} · ${SOURCE_LABEL[r.data_source]}` })),
    ...runs.filter(isPartialRecord).map((r) => ({ value: r.id, label: r.name, group: 'Partial results (stopped early)', hint: `${shortId(r.id)} · ${STATUS_LABEL[r.status]} · partial` })),
  ];
  const referenceOptions: ListOption<string>[] = [
    { value: '', label: 'No reference (absolute values)' },
    ...refOptions.map((r) => ({ value: r.id, label: r.name, hint: `${shortId(r.id)}${isPartialRecord(r) ? ' · partial' : ''}` })),
  ];

  return (
    <Page>
      <PageHeader title="Analytics">
        {selected && (
          <>
            <Listbox label="Experiment" hideLabel value={selected.id} onChange={selectRun} options={runOptions} className="w-[230px]" />
            <Listbox
              label="Show deltas vs"
              hideLabel
              value={refId}
              onChange={(v) => setRefChoice(v ? { for: selected.id, ref: v } : null)}
              options={referenceOptions}
              disabled={refOptions.length === 0}
              active={!!refId}
              className="w-[230px]"
             
            />
            <Divider />
            <ReportMenu experimentId={selected.id} hasResult={selected.has_result} size="md" />
          </>
        )}
      </PageHeader>

      {list.loading ? (
        <Card><SkeletonRows rows={6} /></Card>
      ) : list.error ? (
        <ErrorState error={list.error} title="Could not load experiments" action={<Button size="sm" onClick={() => setListToken((n) => n + 1)}>Retry</Button>} />
      ) : runs.length === 0 ? (
        <Card>
          <EmptyState title="No measured runs yet" action={<Link to="/lab"><Button variant="primary">Open Experiment Lab</Button></Link>}>
            Analytics appear once an experiment returns engine results. Nothing is shown until there is real data to analyse.
          </EmptyState>
        </Card>
      ) : !selected ? (
        <ErrorState error={`No experiment with results matches id ${idParam}.`} title="Experiment not found" action={<Button size="sm" onClick={() => setParams({})}>Show latest run</Button>} />
      ) : (
        <>
          {/* What this run was, in one line ------------------------------------- */}
          <section aria-label="Experiment selection" className="space-y-1 px-0.5 text-[13.5px] text-muted">
            <p data-row className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
              <StatusBadge status={selected.status} />
              {partial && <>·<PartialBadge /></>}
              ·<DataSourceBadge source={selected.data_source} />
              <span className="tabular">
                · {fmtRate(selected.config.rate)} · <span className="capitalize">{selected.config.pattern}</span> · {fmtMs(selected.config.duration_ms)} · {fmtDateTime(selected.finished_at ?? selected.created_at)}
              </span>
            </p>
            {refKey && (
              refCompare.loading ? <p>Computing deltas…</p>
                : refCompare.error ? <p className="text-bad">Deltas unavailable: {refCompare.error.message}</p>
                : refComparison && !refComparison.directly_comparable ? (
                  <p className="text-warn">
                    Deltas hidden: the backend reports these runs are not directly comparable ({refComparison.warnings[0] ?? 'see comparison'}).
                  </p>
                ) : refComparison ? (
                  <div>
                    Deltas are this run vs “{refRecord?.name}” as computed by the backend, ±5% treated as unchanged.
                    {refComparison.warnings.length > 0 && (
                      <ul className="mt-1 space-y-0.5 text-warn">
                        {refComparison.warnings.map((w) => <li key={w}>{w}</li>)}
                      </ul>
                    )}
                  </div>
                ) : null
            )}
          </section>

          {partial && <PartialResultNotice record={selected} />}
          {selected.data_source === 'synthetic' && (
            <Notice title="Synthetic preview">These values were simulated without a QNX target. They are not measurements.</Notice>
          )}

          <div ref={stage} className="flex flex-col gap-3">
            {metrics.loading ? (
              <Card><SkeletonRows rows={8} /></Card>
            ) : metrics.error || !metrics.data || !m ? (
              <ErrorState error={metrics.error ?? 'Metrics unavailable'} title="Could not load metrics" />
            ) : (
              <>
                {/* Measurement strip: one surface cut into readings ------------------- */}
                <StatStrip aria-label="Key measurements" className="grid-cols-2 sm:grid-cols-4 xl:grid-cols-7">
                  {([
                    { label: 'P99 latency', metric: 'latency_p99_us', value: m.latency_us.p99, kind: 'us', lead: true, sub: m.deadline_threshold_us ? `deadline ${fmtUs(m.deadline_threshold_us)}` : undefined },
                    { label: 'P50 latency', metric: 'latency_p50_us', value: m.latency_us.p50, kind: 'us' },
                    { label: 'P95 latency', metric: 'latency_p95_us', value: m.latency_us.p95, kind: 'us' },
                    { label: 'Max latency', metric: 'latency_max_us', value: m.latency_us.max, kind: 'us' },
                    { label: 'Send rate · active', metric: 'send_rate', value: m.send_rate, kind: 'rate', sub: `target ${fmtRate(m.target_average_rate)}`, note: `overall ${metrics.data.derived.overall_send_rate != null ? fmtRate(metrics.data.derived.overall_send_rate) : 'n/a · ended early'}`, help: `${METRIC_HELP.activeRate} ${METRIC_HELP.overallRate}` },
                    { label: 'Delivered · accepted', metric: 'delivery_ratio', value: metrics.data.derived.delivery_ratio, kind: 'pct2', sub: `${fmtInt(m.received)} of ${fmtInt(m.sent_ok)} sent OK`, note: `end-to-end ${fmtPct(endToEndRatio({ end_to_end_ratio: metrics.data.derived.end_to_end_ratio, received: m.received, attempted: m.attempted }), 2)} of attempted`, help: `${METRIC_HELP.delivered} ${METRIC_HELP.endToEnd}` },
                    { label: 'Deadline miss rate', metric: 'deadline_violation_ratio', value: metrics.data.derived.deadline_violation_ratio, kind: 'pct2', sub: `${fmtInt(m.deadline_violations)} late`, warn: m.deadline_violations > 0 },
                  ] as const).map((k) => {
                    const note = 'note' in k ? k.note : undefined;
                    const delta = refComparison?.directly_comparable ? deltaFor(k.metric) : null;
                    const tile = (
                      <MetricTile
                        key={k.metric}
                        label={k.label}
                        figure={{ value: k.value, kind: k.kind }}
                        tone={'warn' in k && k.warn ? 'warn' : 'plain'}
                        sub={'sub' in k ? k.sub : undefined}
                        footer={note || delta ? (
                          <>
                            {note && <p className="-mt-1.5 text-[13px] leading-snug text-muted">{note}</p>}
                            {delta && <DeltaText d={delta} className={note ? 'mt-1.5' : undefined} />}
                          </>
                        ) : undefined}
                        className={cx('lead' in k && 'col-span-2 xl:col-span-1')}
                      />
                    );
                    // The full definition rides on the reading as a native tooltip: the strip
                    // clips its corners, so a pop-up tip inside it would be cut off.
                    return 'help' in k ? <div key={k.metric} title={k.help} className="flex bg-card [&>*]:flex-1">{tile}</div> : tile;
                  })}
                </StatStrip>

                {/* Latency: the distribution beside what became of every pulse --------- */}
                <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
                  <Card className="xl:col-span-2" aria-label="Latency histogram">
                    <CardHeader title="Latency distribution" subtitle="Engine histogram (log₂ buckets) with percentile markers" />
                    <LatencyHistogram metrics={metrics.data} />
                  </Card>
                  <Card aria-label="Pulse delivery">
                    <CardHeader title="Pulse delivery" />
                    <OutcomeDonut breakdown={outcomeBreakdown(m)} />
                    <p data-row className="mt-3 border-t border-line pt-3 text-[13px] leading-relaxed text-muted">Every attempted pulse lands in exactly one outcome.</p>
                  </Card>
                </div>

                <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
                  <Card className="xl:col-span-2" aria-label="Percentile analysis">
                    <CardHeader title="Percentile analysis" subtitle={`${fmtInt(m.latency_us.count)} latency samples · send → receive, measured in the guest`} />
                    <PercentileLadder latency={m.latency_us} deadlineUs={m.deadline_threshold_us} />
                  </Card>
                  <Card aria-label="Deadline analysis">
                    <CardHeader title="Deadline analysis" subtitle={`Threshold ${fmtUs(m.deadline_threshold_us)} per pulse`} />
                    <DeadlineCard metrics={metrics.data} />
                  </Card>
                </div>

                {metrics.data.intervals.length > 0 && (
                  <Card aria-label="Latency per interval">
                    <CardHeader title="Latency per interval" subtitle="Recorded by the engine for each window of the run; not a continuous trace" />
                    <IntervalTimeline intervals={metrics.data.intervals} intervalMs={selected.config.interval_ms} deadlineUs={m.deadline_threshold_us} />
                  </Card>
                )}
              </>
            )}
          </div>

          {/* Advisor ------------------------------------------------------------- */}
          <AdvisorPanel
            advisor={advisor.data}
            loading={advisor.loading}
            error={advisor.error}
            onApply={applySuggestion}
            applyLabel="Open in Lab with this configuration"
          />

          {/* Comparison: one line on the page, the workspace in a window over it ---- */}
          <Card id="compare" className="scroll-mt-6" aria-label="Comparison workspace">
            <CardHeader
              className="mb-0!"
              title="Comparison workspace"
              subtitle={<>Compare “{selected.name}” with up to 10 other runs from the same data source.</>}
              action={<Button size="sm" aria-haspopup="dialog" onClick={() => setCompareOpen(true)}>Open</Button>}
            />
          </Card>
          <Dialog
            open={compareOpen}
            onClose={() => setCompareOpen(false)}
            title="Comparison workspace"
            subtitle="Deltas, verdicts and configuration differences computed by the backend (POST /api/compare)"
          >
            <ComparisonWorkspace key={selected.id} baseline={selected} pool={list.data?.items ?? []} initialCandidates={initialCandidates} />
          </Dialog>

          {/* Technical details -------------------------------------------------- */}
          {metrics.data && (
            <Card aria-label="Technical details">
              <CardHeader title="Technical details" subtitle="Environment, estimates and limitations reported with this result" />
              {hypervisorNote && (
                <Notice tone="plain" className="mb-3" title="Virtualised environment">{hypervisorNote}</Notice>
              )}
              <div className="divide-y divide-line">
                <Details title="Environment" count={Object.keys(metrics.data.environment).length}>
                  <dl className="grid gap-x-8 sm:grid-cols-2">
                    {Object.entries(metrics.data.environment).map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-3 py-1">
                        <dt className="font-mono text-[13px] text-muted">{k}</dt>
                        <dd className="truncate font-mono text-[13px] text-strong" title={String(v)}>{typeof v === 'object' ? JSON.stringify(v) : String(v)}</dd>
                      </div>
                    ))}
                  </dl>
                </Details>
                <Details title="Limitations" count={metrics.data.limitations.length}>
                  <ul className="list-disc space-y-1 pl-5 text-[13.5px] leading-relaxed text-ink">{metrics.data.limitations.map((l) => <li key={l}>{l}</li>)}</ul>
                </Details>
                <Details title="Warnings" count={metrics.data.warnings.length}>
                  {metrics.data.warnings.length
                    ? <ul className="list-disc space-y-1 pl-5 text-[13.5px] text-warn">{metrics.data.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
                    : <p className="text-[13.5px] text-muted">No warnings were reported for this run.</p>}
                </Details>
                <Details title="Estimates (not measured)" count={metrics.data.estimates.notes.length}>
                  <dl className="mb-2 grid gap-x-8 gap-y-1.5 text-[13.5px] sm:grid-cols-2">
                    <div className="flex justify-between gap-3"><dt className="text-muted">Receiver utilisation</dt><dd className="tabular text-strong">{fmtPct(metrics.data.estimates.receiver_utilization_estimate)}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-muted">Receiver capacity</dt><dd className="tabular text-strong">{fmtRate(metrics.data.estimates.receiver_capacity_estimate_pps)}</dd></div>
                  </dl>
                  <ul className="list-disc space-y-1 pl-5 text-[13.5px] text-muted">{metrics.data.estimates.notes.map((n) => <li key={n}>{n}</li>)}</ul>
                </Details>
                <Details title="Send & receive errors" count={(m?.send_errors.length ?? 0) + (m?.receive_errors.length ?? 0)}>
                  {m && (m.send_errors.length || m.receive_errors.length) ? (
                    <ul className="space-y-1 font-mono text-[13px] text-ink">
                      {[...m.send_errors.map((e) => ({ ...e, dir: 'send' })), ...m.receive_errors.map((e) => ({ ...e, dir: 'receive' }))].map((e) => (
                        <li key={`${e.dir}-${e.errno}`}>{e.dir} · {e.name} ({e.errno}) × {fmtInt(e.count)}</li>
                      ))}
                    </ul>
                  ) : <p className="text-[13.5px] text-muted">No send or receive errors were recorded.</p>}
                </Details>
              </div>
            </Card>
          )}
        </>
      )}
    </Page>
  );
}

/** A delta against the reference run: the change as a word or a percentage, in its verdict's ink. */
function DeltaText({ d, className }: { d: MetricDelta; className?: string }) {
  const v = VERDICT[d.verdict];
  return (
    <p className={cx('tabular truncate text-[13px] leading-snug', VERDICT_INK[d.verdict], className)} title={d.note ?? `${v.label} vs reference`}>
      {deltaText(d) ?? v.label} <span className="text-muted">vs ref</span>
    </p>
  );
}

/** One line that opens to its detail; the detail comes down from the line that opened it. */
function Details({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  const body = useRef<HTMLDivElement>(null);
  return (
    <details
      data-row
      className="group"
      onToggle={(e) => {
        if (!e.currentTarget.open || still()) return;
        body.current?.animate([{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }], { duration: MK.piece, easing: MK.out });
      }}
    >
      <summary className="flex h-[37px] cursor-pointer list-none items-center justify-between gap-3 rounded-[4px] text-[14px] text-ink transition-colors hover:text-strong [&::-webkit-details-marker]:hidden">
        <span>{title} <span className="tabular ml-1.5 text-[13px] text-quiet">{count}</span></span>
        <ChevronDown className="size-4 text-quiet transition-transform group-open:rotate-180" strokeWidth={1.75} aria-hidden />
      </summary>
      <div ref={body} className="pt-1 pb-3">{children}</div>
    </details>
  );
}
