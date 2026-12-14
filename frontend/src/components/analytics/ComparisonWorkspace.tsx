import { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { CircleCheck, GitCompareArrows, Search, TriangleExclamationPoint } from 'lucide-react';
import { api, ApiError } from '../../api/client';
import { MAX_COMPARE, type CandidateComparison, type ComparisonReport, type ExperimentRecord } from '../../api/types';
import { deltaText, fmtConfigValue, metricFormat, metricLabel, VERDICT } from '../../lib/compare';
import { isPartialRecord, SOURCE_LABEL } from '../../lib/experiments';
import { fmtDateTime, fmtRate, fmtUs, shortId } from '../../lib/format';
import { EASE_OUT, DURATION } from '../../lib/motion';
import { cx } from '../../lib/cx';
import { ChartTooltipCard } from '../charts/ChartTooltip';
import { AXIS_TICK, CURSOR, GRID_STROKE, RUN_COLORS } from '../charts/chartTheme';
import { SeriesLegend } from '../charts/LatencyTrendChart';
import { DataSourceBadge, PartialBadge, Pill, StatusBadge } from '../ui/Badges';
import { Button } from '../ui/Button';
import { EmptyState, ErrorState, Notice, SkeletonRows } from '../ui/States';
import { SectionLabel } from '../ui/Card';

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
  const reduce = useReducedMotion();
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
    <div className="grid gap-6 xl:grid-cols-[minmax(280px,340px)_1fr]">
      {/* Picker ------------------------------------------------------------- */}
      <div className="min-w-0">
        <SectionLabel>Baseline</SectionLabel>
        <RunChip record={baseline} color={RUN_COLORS[0]} />
        <div className="mt-5 flex items-center justify-between gap-2">
          <SectionLabel className="mb-0">Candidates</SectionLabel>
          <span className="tabular text-[12px] text-muted">{selected.length} / {MAX_CANDIDATES} selected</span>
        </div>
        <label className="relative mt-2 block">
          <span className="sr-only">Filter candidate runs</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-subtle" aria-hidden />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by name or id"
            className="h-9 w-full rounded-xl border border-line bg-card pr-3 pl-8 text-[13px] text-plum placeholder:text-subtle focus:border-rose/40 focus:ring-2 focus:ring-rose/15 focus:outline-none"
          />
        </label>
        <ul className="scroll-thin mt-2 max-h-[320px] space-y-1 overflow-y-auto pr-1" aria-label="Candidate runs">
          {filtered.length === 0 && <li className="px-2 py-6 text-center text-[13px] text-muted">No other runs with results.</li>}
          {filtered.map((r) => {
            const otherSource = r.data_source !== baseline.data_source;
            const checked = selected.includes(r.id);
            const full = !checked && selected.length >= MAX_CANDIDATES;
            const disabled = otherSource || full;
            return (
              <li key={r.id}>
                <label
                  className={cx(
                    'flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2 transition-colors',
                    checked ? 'border-rose/30 bg-rose-50/60' : 'border-transparent hover:bg-plum/[0.03]',
                    disabled && 'cursor-not-allowed opacity-55 hover:bg-transparent',
                  )}
                  title={otherSource ? `${SOURCE_LABEL[r.data_source]} runs cannot be compared with ${SOURCE_LABEL[baseline.data_source]} runs` : full ? `At most ${MAX_CANDIDATES} candidates` : undefined}
                >
                  <input type="checkbox" className="mt-0.5 size-4 accent-[#e8577e]" checked={checked} disabled={disabled} onChange={() => toggle(r.id)} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-plum">{r.name}</span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-muted">
                      <span className="font-mono">{shortId(r.id)}</span>·<span>{fmtRate(r.config.rate)}</span>·<span className="capitalize">{r.config.pattern}</span>
                      {isPartialRecord(r) && <PartialBadge />}
                      {otherSource && <span className="text-gold-800">different source</span>}
                    </span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
        <div className="mt-4 flex items-end gap-2">
          <label className="flex-1 text-[12px] font-medium text-plum">
            Tolerance
            <span className="mt-1 flex h-9 items-center rounded-xl border border-line bg-card pr-3 focus-within:border-rose/40 focus-within:ring-2 focus-within:ring-rose/15">
              <input
                type="number" min={0} max={100} step={1} value={tolerance}
                onChange={(e) => setTolerance(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                className="tabular h-full w-full min-w-0 bg-transparent px-3 text-[13px] focus:outline-none"
                aria-describedby="tol-help"
              />
              <span className="text-[12px] text-muted">%</span>
            </span>
          </label>
          <Button variant="primary" icon={GitCompareArrows} onClick={run} disabled={!selected.length} loading={loading}>Compare</Button>
        </div>
        <p id="tol-help" className="mt-1.5 text-[12px] text-subtle">Changes within ± tolerance are reported as unchanged.</p>
      </div>

      {/* Results ------------------------------------------------------------ */}
      <div className="min-w-0" aria-live="polite">
        {!submitted ? (
          <EmptyState icon={GitCompareArrows} title="Choose runs to compare">
            Select up to {MAX_CANDIDATES} runs from the same data source. The backend computes every delta and flags runs that are not directly comparable.
          </EmptyState>
        ) : loading ? (
          <SkeletonRows rows={6} />
        ) : error || !report ? (
          <ErrorState error={error ?? 'No comparison returned'} title="Comparison failed" />
        ) : (
          <AnimatePresence mode="wait">
            <motion.div
              key={report.generated_at}
              initial={reduce ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: DURATION.card, ease: EASE_OUT }}
              className="space-y-6"
            >
              <ComparisonResults report={report} byId={byId} />
            </motion.div>
          </AnimatePresence>
        )}
      </div>
    </div>
  );
}

function RunChip({ record, color }: { record: ExperimentRecord; color: string }) {
  return (
    <div className="flex items-start gap-2.5 rounded-xl border border-line bg-card px-3 py-2.5">
      <span className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
      <div className="min-w-0">
        <p className="truncate text-[13px] font-semibold text-plum">{record.name}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-muted">
          <span className="font-mono">{shortId(record.id)}</span>·<span>{fmtRate(record.config.rate)}</span>·<span className="capitalize">{record.config.pattern}</span>
          {isPartialRecord(record) && <PartialBadge />}
        </p>
      </div>
    </div>
  );
}

function ComparisonResults({ report, byId }: { report: ComparisonReport; byId: Map<string, ExperimentRecord> }) {
  const animate = !useReducedMotion();
  const base = byId.get(report.baseline_id);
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
    <>
      <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
        <span>Baseline <span className="font-medium text-plum">{report.baseline_name}</span></span>
        {base && <DataSourceBadge source={base.data_source} compact />}
        <span>· tolerance ±{report.tolerance_pct}% · generated {fmtDateTime(report.generated_at)}</span>
      </div>

      {anyIndirect && (
        <Notice icon={TriangleExclamationPoint} title="Some runs are not directly comparable">
          The backend flagged differences in environment, load pattern or completion status. Their deltas are shown for reference only and are marked below.
        </Notice>
      )}

      <div>
        <SectionLabel>Latency percentiles · lower is better</SectionLabel>
        <div className="h-[240px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={latencyData} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="24%" barGap={2}>
              <CartesianGrid stroke={GRID_STROKE} vertical={false} />
              <XAxis dataKey="metric" tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: GRID_STROKE }} dy={4} />
              <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={72} tickFormatter={(v: number) => (v === 0 ? '0' : fmtUs(v))} />
              <Tooltip
                cursor={{ fill: '#201A35', fillOpacity: 0.035, ...CURSOR }}
                content={({ active, payload, label }) =>
                  active && payload?.length ? (
                    <ChartTooltipCard
                      title={`${label} latency`}
                      rows={payload.map((p, i) => ({ label: chartRuns[i]?.name ?? '', value: fmtUs(p.value as number | null), color: RUN_COLORS[i] }))}
                    />
                  ) : null}
              />
              {chartRuns.map((r, i) => (
                <Bar key={r.id} dataKey={`r${i}`} name={r.name} fill={RUN_COLORS[i]} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={animate} animationDuration={600} animationBegin={i * 50} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
        <SeriesLegend className="mt-2" items={chartRuns.map((r, i) => ({ label: i === 0 ? `${r.name} (baseline)` : r.name, color: RUN_COLORS[i], kind: 'dot' as const }))} />
        {runs.length > CHART_RUNS && <p className="mt-1 text-[12px] text-subtle">Chart shows the baseline and first {CHART_RUNS - 1} candidates; the table lists all {runs.length - 1}.</p>}
      </div>

      <div>
        <SectionLabel>Metric deltas · candidate vs baseline</SectionLabel>
        <div className="scroll-thin overflow-x-auto rounded-tile border border-line">
          <table className="w-full min-w-[560px] text-[12.5px]">
            <caption className="sr-only">Metric deltas returned by the comparison endpoint</caption>
            <thead className="bg-plum/[0.025] text-left text-[11.5px] font-semibold tracking-wide text-muted uppercase">
              <tr>
                <th scope="col" className="px-3 py-2.5">Metric</th>
                <th scope="col" className="px-3 py-2.5 text-right">Baseline</th>
                {report.comparisons.map((c, i) => (
                  <th key={c.candidate_id} scope="col" className="px-3 py-2.5 text-right normal-case">
                    <span className="inline-flex max-w-[180px] items-center gap-1.5">
                      <span className="size-2 shrink-0 rounded-full" style={{ background: RUN_COLORS[(i + 1) % RUN_COLORS.length] }} aria-hidden />
                      <span className="truncate text-plum" title={c.candidate_name}>{c.candidate_name}</span>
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
                  <tr key={key} className="border-t border-line-soft">
                    <th scope="row" className="px-3 py-2 text-left font-medium text-plum">{metricLabel(key)}</th>
                    <td className="tabular px-3 py-2 text-right font-mono text-plum">{metricFormat(key, first.baseline)}</td>
                    {report.comparisons.map((c) => {
                      const d = c.metrics.find((m) => m.metric === key);
                      if (!d) return <td key={c.candidate_id} className="px-3 py-2 text-right">—</td>;
                      const v = VERDICT[c.directly_comparable ? d.verdict : 'not_comparable'];
                      const pct = deltaText(d);
                      return (
                        <td key={c.candidate_id} className="px-3 py-2 text-right">
                          <span className="tabular font-mono text-plum">{metricFormat(key, d.candidate)}</span>
                          <span className={cx('ml-2 inline-flex h-5 items-center rounded-full px-1.5 text-[11px] font-semibold ring-1 ring-inset', v.cls)} title={d.note ?? v.label}>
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
        <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-muted">
          {(['improvement', 'regression', 'unchanged', 'not_comparable'] as const).map((k) => (
            <span key={k} className="inline-flex items-center gap-1.5"><span className={cx('size-2 rounded-full', VERDICT[k].dot)} aria-hidden />{VERDICT[k].label}</span>
          ))}
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {report.comparisons.map((c, i) => <CandidateCard key={c.candidate_id} c={c} color={RUN_COLORS[(i + 1) % RUN_COLORS.length]} record={byId.get(c.candidate_id)} />)}
      </div>
    </>
  );
}

function CandidateCard({ c, color, record }: { c: CandidateComparison; color: string; record?: ExperimentRecord }) {
  return (
    <div className="rounded-tile border border-line bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="flex min-w-0 items-center gap-2 text-[13px] font-semibold text-plum">
          <span className="size-2.5 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
          <span className="truncate">{c.candidate_name}</span>
        </p>
        <div className="flex flex-wrap gap-1.5">
          {record && <StatusBadge status={record.status} />}
          {record && isPartialRecord(record) && <PartialBadge />}
          {c.directly_comparable
            ? <Pill className="bg-mint-50 text-mint-700 ring-mint/25"><CircleCheck className="size-3" aria-hidden /> Directly comparable</Pill>
            : <Pill className="bg-gold-50 text-gold-800 ring-gold/30"><TriangleExclamationPoint className="size-3" aria-hidden /> Not directly comparable</Pill>}
        </div>
      </div>
      {c.config_differences.length > 0 ? (
        <table className="mt-3 w-full text-[12px]">
          <caption className="mb-1 text-left text-[11.5px] font-semibold text-muted">Configuration differences</caption>
          <tbody>
            {c.config_differences.map((d) => (
              <tr key={d.field} className="border-t border-line-soft">
                <th scope="row" className="py-1.5 pr-2 text-left font-mono font-normal text-muted">{d.field}</th>
                <td className="tabular py-1.5 text-right font-mono text-plum">{fmtConfigValue(d.baseline)}</td>
                <td className="px-1.5 text-subtle" aria-hidden>→</td>
                <td className="tabular py-1.5 text-right font-mono font-medium text-plum">{fmtConfigValue(d.candidate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="mt-3 text-[12px] text-muted">Identical configuration.</p>
      )}
      {c.warnings.length > 0 && (
        <ul className="mt-3 space-y-1">
          {c.warnings.map((w) => (
            <li key={w} className="flex items-start gap-1.5 text-[12px] leading-relaxed text-gold-800">
              <TriangleExclamationPoint className="mt-0.5 size-3 shrink-0" aria-hidden />{w}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
