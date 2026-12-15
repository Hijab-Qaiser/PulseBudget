import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Search } from 'lucide-react';
import { api, ApiError } from '../../api/client';
import { MAX_COMPARE, type CandidateComparison, type ComparisonReport, type ExperimentRecord, type Verdict } from '../../api/types';
import { deltaText, fmtConfigValue, metricFormat, metricLabel, VERDICT } from '../../lib/compare';
import { isPartialRecord, SOURCE_LABEL } from '../../lib/experiments';
import { fmtDateTime, fmtRate, fmtUs, shortId } from '../../lib/format';
import { arriveRows } from '../../motion/presence';
import { cx } from '../../lib/cx';
import { ChartTooltipCard } from '../charts/ChartTooltip';
import { AXIS_TICK, GRID_DASH, GRID_STROKE, RUN_COLORS } from '../charts/chartTheme';
import { SeriesLegend } from '../charts/LatencyTrendChart';
import { DataSourceBadge, PartialBadge, StatusBadge } from '../ui/Badges';
import { Button } from '../ui/Button';
import { EmptyState, ErrorState, Notice, SkeletonRows } from '../ui/States';
import { SectionLabel } from '../ui/Card';
import { RiseBar, type RiseBarProps } from './RiseBar';
import { VERDICT_INK } from './verdictInk';

const CHART_RUNS = RUN_COLORS.length;
const MAX_CANDIDATES = MAX_COMPARE - 1;

const TABLE_METRICS = [
  'latency_p50_us', 'latency_p95_us', 'latency_p99_us', 'latency_max_us',
  'send_rate', 'overall_send_rate', 'receive_rate', 'delivery_ratio', 'end_to_end_ratio', 'send_failure_rate',
  'deadline_violations', 'deadline_violation_ratio', 'not_observed_before_drain_timeout', 'peak_outstanding_observed',
];

interface Result { key: string; data: ComparisonReport | null; error: ApiError | null }

const keyOf = (baselineId: string, ids: string[], tol: number) => `${baselineId}|${[...ids].sort().join(',')}|${tol}`;

/**
 * Compares the selected run (baseline) against up to ten candidates through
 * POST /api/compare. Every number shown comes from that response; runs from a
 * different data source cannot be selected, and the backend's own
 * directly-comparable verdict and warnings are always displayed.
 */
export function ComparisonWorkspace({ baseline, pool, initialCandidates = [], onDone }: {
  baseline: ExperimentRecord;
  pool: ExperimentRecord[];
  initialCandidates?: string[];
  onDone?: (report: ComparisonReport | null) => void;
}) {
  const [selected, setSelected] = useState<string[]>(() => initialCandidates.filter((id) => id !== baseline.id).slice(0, MAX_CANDIDATES));
  const [tolerance, setTolerance] = useState(5);
  const [query, setQuery] = useState('');
  const [submitted, setSubmitted] = useState<string | null>(() =>
    initialCandidates.length ? keyOf(baseline.id, initialCandidates.filter((id) => id !== baseline.id).slice(0, MAX_CANDIDATES), 5) : null);
  const [result, setResult] = useState<Result | null>(null);

  const candidates = useMemo(() => pool.filter((r) => r.id !== baseline.id && r.has_result), [pool, baseline.id]);
  const filtered = candidates.filter((r) => !query || r.name.toLowerCase().includes(query.toLowerCase()) || r.id.startsWith(query.toLowerCase()));

  useEffect(() => {
    if (!submitted) return undefined;
    const [, ids, tol] = submitted.split('|');
    const ctrl = new AbortController();
    api.compare({ baseline_id: baseline.id, candidate_ids: ids.split(','), tolerance_pct: Number(tol) }, ctrl.signal).then(
      (data) => { setResult({ key: submitted, data, error: null }); onDone?.(data); },
      (e: unknown) => {
        if ((e as Error)?.name === 'AbortError') return;
        setResult({ key: submitted, data: null, error: e instanceof ApiError ? e : new ApiError(0, 'unknown', String(e)) });
        onDone?.(null);
      },
    );
    return () => ctrl.abort();
  }, [submitted, baseline.id, onDone]);

  const loading = !!submitted && result?.key !== submitted;
  const report = result && result.key === submitted ? result.data : null;
  const error = result && result.key === submitted ? result.error : null;
  const byId = useMemo(() => new Map(pool.map((r) => [r.id, r])), [pool]);

  const toggle = (id: string) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= MAX_CANDIDATES ? s : [...s, id]));

  const run = () => { if (selected.length) setSubmitted(keyOf(baseline.id, selected, tolerance)); };

  return (
    <div className="grid gap-x-6 gap-y-5 xl:grid-cols-[minmax(260px,300px)_minmax(0,1fr)]">
      {/* Picker ------------------------------------------------------------- */}
      <div className="min-w-0 xl:border-r xl:border-line xl:pr-6">
        <SectionLabel>Baseline</SectionLabel>
        <RunLine record={baseline} color={RUN_COLORS[0]} />
        <SectionLabel className="mt-4" action={<span className="tabular text-[13px] text-muted">{selected.length} / {MAX_CANDIDATES} selected</span>}>Candidates</SectionLabel>
        <label className="relative block">
          <span className="sr-only">Filter candidate runs</span>
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-quiet" strokeWidth={1.75} aria-hidden />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by name or id"
            className="h-[33px] w-full rounded-ctl border border-line-strong bg-transparent pr-3 pl-8 text-[14px] text-strong transition-colors placeholder:text-quiet hover:bg-hover focus:bg-transparent"
          />
        </label>
        <ul className="scroll-thin scroll-fade mt-2 max-h-[320px] overflow-y-auto" aria-label="Candidate runs">
          {filtered.length === 0 && <li className="px-2 py-6 text-center text-[13.5px] text-muted">No other runs with results.</li>}
          {filtered.map((r) => {
            const otherSource = r.data_source !== baseline.data_source;
            const checked = selected.includes(r.id);
            const full = !checked && selected.length >= MAX_CANDIDATES;
            const disabled = otherSource || full;
            return (
              <li key={r.id}>
                <label
                  className={cx(
                    'flex items-start gap-2.5 rounded-[6px] px-2 py-1.5 transition-colors',
                    checked && 'bg-sel',
                    disabled ? 'cursor-not-allowed opacity-55' : cx('cursor-pointer', !checked && 'hover:bg-hover'),
                  )}
                  title={otherSource ? `${SOURCE_LABEL[r.data_source]} runs cannot be compared with ${SOURCE_LABEL[baseline.data_source]} runs` : full ? `At most ${MAX_CANDIDATES} candidates` : undefined}
                >
                  <input type="checkbox" className="mt-[2px]" checked={checked} disabled={disabled} onChange={() => toggle(r.id)} />
                  <span className="min-w-0 flex-1">
                    <span className={cx('block truncate text-[14px]', checked ? 'font-medium text-strong' : 'text-ink')}>{r.name}</span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[13px] text-muted">
                      <span className="font-mono text-[13px]">{shortId(r.id)}</span>·<span className="tabular">{fmtRate(r.config.rate)}</span>·<span className="capitalize">{r.config.pattern}</span>
                      {isPartialRecord(r) && <span className="inline-flex items-center gap-x-1.5 whitespace-nowrap">·<PartialBadge /></span>}
                      {otherSource && <span className="whitespace-nowrap">· <span className="text-warn">different source</span></span>}
                    </span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
        <div className="mt-3 flex items-end gap-2 border-t border-line pt-3">
          <label className="flex-1 text-[13px] text-muted">
            Tolerance
            <span className="mt-1 flex h-[33px] items-center rounded-ctl border border-line-strong pr-3 focus-within:border-strong">
              <input
                type="number" min={0} max={100} step={1} value={tolerance}
                onChange={(e) => setTolerance(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                className="tabular h-full w-full min-w-0 bg-transparent px-3 text-[14px] text-strong focus:outline-none"
                aria-describedby="tol-help"
              />
              <span className="text-[13.5px] text-muted">%</span>
            </span>
          </label>
          <Button variant="primary" onClick={run} disabled={!selected.length} loading={loading}>Compare</Button>
        </div>
        <p id="tol-help" className="mt-1.5 text-[13px] text-muted">Changes within ± tolerance are reported as unchanged.</p>
      </div>

      {/* Results ------------------------------------------------------------ */}
      <div className="min-w-0" aria-live="polite">
        {!submitted ? (
          <EmptyState title="Choose runs to compare">
            Select up to {MAX_CANDIDATES} runs from the same data source. The backend computes every delta and flags runs that are not directly comparable.
          </EmptyState>
        ) : loading ? (
          <SkeletonRows rows={6} />
        ) : error || !report ? (
          <ErrorState error={error ?? 'No comparison returned'} title="Comparison failed" />
        ) : (
          <ComparisonResults report={report} byId={byId} />
        )}
      </div>
    </div>
  );
}

/** A run named in one line: its chart colour as a key, then what it was. */
function RunLine({ record, color }: { record: ExperimentRecord; color: string }) {
  return (
    <div className="min-w-0">
      <p className="flex min-w-0 items-center gap-2 text-[14px] font-medium text-strong">
        <span className="size-2 shrink-0 rounded-[2px]" style={{ background: color }} aria-hidden />
        <span className="truncate">{record.name}</span>
      </p>
      <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 pl-4 text-[13px] text-muted">
        <span className="font-mono text-[13px]">{shortId(record.id)}</span>·<span className="tabular">{fmtRate(record.config.rate)}</span>·<span className="capitalize">{record.config.pattern}</span>
        {isPartialRecord(record) && <span className="inline-flex items-center gap-x-1.5 whitespace-nowrap">·<PartialBadge /></span>}
      </p>
    </div>
  );
}

function ComparisonResults({ report, byId }: { report: ComparisonReport; byId: Map<string, ExperimentRecord> }) {
  const base = byId.get(report.baseline_id);
  // A new report settles in row by row; it never swaps under the reader.
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { arriveRows(root.current); }, [report.generated_at]);
  const runs = [
    { id: report.baseline_id, name: report.baseline_name, metrics: report.comparisons[0]?.metrics.map((m) => ({ metric: m.metric, value: m.baseline })) ?? [] },
    ...report.comparisons.map((c) => ({ id: c.candidate_id, name: c.candidate_name, metrics: c.metrics.map((m) => ({ metric: m.metric, value: m.candidate })) })),
  ];
  const chartRuns = runs.slice(0, CHART_RUNS);
  const value = (run: (typeof runs)[number], key: string) => run.metrics.find((m) => m.metric === key)?.value ?? null;
  const latencyData = (['latency_p50_us', 'latency_p95_us', 'latency_p99_us'] as const).map((k) => ({
    metric: metricLabel(k).replace(' latency', ''),
    ...Object.fromEntries(chartRuns.map((r, i) => [`r${i}`, value(r, k)])),
  }));
  const anyIndirect = report.comparisons.some((c) => !c.directly_comparable);

  return (
    <div ref={root} className="space-y-5">
      <div data-row className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13.5px] text-muted">
        <span>Baseline <span className="font-medium text-strong">{report.baseline_name}</span></span>
        {base && <>·<DataSourceBadge source={base.data_source} compact /></>}
        <span>· tolerance ±{report.tolerance_pct}% · generated {fmtDateTime(report.generated_at)}</span>
      </div>

      {anyIndirect && (
        <Notice title="Some runs are not directly comparable">
          The backend flagged differences in environment, load pattern or completion status. Their deltas are shown for reference only and are marked below.
        </Notice>
      )}

      <div data-row>
        <SectionLabel>Latency percentiles · lower is better</SectionLabel>
        <div className="h-[220px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={latencyData} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="28%" barGap={3}>
              <CartesianGrid stroke={GRID_STROKE} strokeDasharray={GRID_DASH} vertical={false} />
              <XAxis dataKey="metric" tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: GRID_STROKE }} dy={4} />
              <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={72} tickFormatter={(v: number) => (v === 0 ? '0' : fmtUs(v))} />
              <Tooltip
                cursor={{ fill: 'var(--hover)' }}
                content={({ active, payload, label }) =>
                  active && payload?.length ? (
                    <ChartTooltipCard
                      title={`${label} latency`}
                      rows={payload.map((p, i) => ({ label: chartRuns[i]?.name ?? '', value: fmtUs(p.value as number | null), color: RUN_COLORS[i] }))}
                    />
                  ) : null}
              />
              {chartRuns.map((r, i) => (
                <Bar
                  key={r.id}
                  dataKey={`r${i}`}
                  name={r.name}
                  fill={RUN_COLORS[i]}
                  maxBarSize={18}
                  isAnimationActive={false}
                  shape={(p: unknown) => { const b = p as RiseBarProps; return <RiseBar x={b.x} y={b.y} width={b.width} height={b.height} fill={RUN_COLORS[i]} index={(b.index ?? 0) * chartRuns.length + i} />; }}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
        <SeriesLegend className="mt-2" items={chartRuns.map((r, i) => ({ label: i === 0 ? `${r.name} (baseline)` : r.name, color: RUN_COLORS[i], kind: 'dot' as const }))} />
        {runs.length > CHART_RUNS && <p className="mt-1 text-[13px] text-muted">Chart shows the baseline and first {CHART_RUNS - 1} candidates; the table lists all {runs.length - 1}.</p>}
      </div>

      <div>
        <SectionLabel>Metric deltas · candidate vs baseline</SectionLabel>
        <div className="scroll-thin overflow-x-auto">
          <table className="w-full min-w-[560px] text-[13.5px]">
            <caption className="sr-only">Metric deltas returned by the comparison endpoint</caption>
            <thead className="text-left text-strong">
              <tr className="border-b border-line-strong">
                <th scope="col" className="py-2 pr-3 font-semibold">Metric</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Baseline</th>
                {report.comparisons.map((c, i) => (
                  <th key={c.candidate_id} scope="col" className="py-2 pl-3 text-right font-semibold">
                    <span className="inline-flex max-w-[200px] items-center gap-1.5">
                      <span className="size-2 shrink-0 rounded-[2px]" style={{ background: RUN_COLORS[(i + 1) % RUN_COLORS.length] }} aria-hidden />
                      <span className="truncate" title={c.candidate_name}>{c.candidate_name}</span>
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {TABLE_METRICS.map((key) => {
                const first = report.comparisons[0]?.metrics.find((m) => m.metric === key);
                if (!first) return null;
                return (
                  <tr key={key} data-row className="border-b border-line last:border-b-0">
                    <th scope="row" className="py-1.5 pr-3 text-left font-normal text-ink">{metricLabel(key)}</th>
                    <td className="tabular px-3 py-1.5 text-right text-ink">{metricFormat(key, first.baseline)}</td>
                    {report.comparisons.map((c) => {
                      const d = c.metrics.find((m) => m.metric === key);
                      if (!d) return <td key={c.candidate_id} className="py-1.5 pl-3 text-right text-quiet">—</td>;
                      const verdict: Verdict = c.directly_comparable ? d.verdict : 'not_comparable';
                      const v = VERDICT[verdict];
                      const pct = deltaText(d);
                      return (
                        <td key={c.candidate_id} className="py-1.5 pl-3 text-right whitespace-nowrap">
                          <span className="tabular text-ink">{metricFormat(key, d.candidate)}</span>
                          <span className={cx('tabular ml-2 inline-block min-w-[4.5em] text-[13px]', VERDICT_INK[verdict])} title={d.note ?? v.label}>
                            {pct ?? v.label}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-[13px]">
          {(['improvement', 'regression', 'unchanged', 'not_comparable'] as const).map((k) => (
            <span key={k} className={VERDICT_INK[k]}>{VERDICT[k].label}</span>
          ))}
        </p>
      </div>

      <div className="grid gap-x-8 lg:grid-cols-2">
        {report.comparisons.map((c, i) => <CandidateNotes key={c.candidate_id} c={c} color={RUN_COLORS[(i + 1) % RUN_COLORS.length]} record={byId.get(c.candidate_id)} />)}
      </div>
    </div>
  );
}

/** What differs about one candidate: its state, whether the backend calls it comparable, and its configuration changes. */
function CandidateNotes({ c, color, record }: { c: CandidateComparison; color: string; record?: ExperimentRecord }) {
  return (
    <div data-row className="border-t border-line py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="flex min-w-0 items-center gap-2 text-[14px] font-medium text-strong">
          <span className="size-2 shrink-0 rounded-[2px]" style={{ background: color }} aria-hidden />
          <span className="truncate">{c.candidate_name}</span>
        </p>
        <p className="flex flex-wrap items-center gap-x-1.5 text-[13px] text-muted">
          {record && <><StatusBadge status={record.status} />·</>}
          {record && isPartialRecord(record) && <><PartialBadge />·</>}
          {c.directly_comparable ? <span>Directly comparable</span> : <span className="font-medium text-warn">Not directly comparable</span>}
        </p>
      </div>
      {c.config_differences.length > 0 ? (
        <table className="mt-2 w-full text-[13px]">
          <caption className="mb-1 text-left text-[13px] text-muted">Configuration differences</caption>
          <tbody>
            {c.config_differences.map((d) => (
              <tr key={d.field} className="border-t border-line">
                <th scope="row" className="py-1.5 pr-2 text-left font-mono text-[13px] font-normal text-muted">{d.field}</th>
                <td className="tabular py-1.5 text-right text-muted">{fmtConfigValue(d.baseline)}</td>
                <td className="px-1.5 text-quiet" aria-hidden>→</td>
                <td className="tabular py-1.5 text-right font-medium text-strong">{fmtConfigValue(d.candidate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="mt-2 text-[13px] text-muted">Identical configuration.</p>
      )}
      {c.warnings.length > 0 && (
        <ul className="mt-2 space-y-1">
          {c.warnings.map((w) => <li key={w} className="text-[13px] leading-relaxed text-warn">{w}</li>)}
        </ul>
      )}
    </div>
  );
}
