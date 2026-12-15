import { useNavigate } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import type { ApiError } from '../../api/client';
import type { AdvisorReport, ExperimentConfig, ExperimentRecord, MetricsResponse } from '../../api/types';
import { outcomeBreakdown } from '../../lib/outcomes';
import { fmtDateTime, fmtInt, fmtMs, fmtPct, fmtRate, fmtUs } from '../../lib/format';
import { endToEndRatio, isPartialRecord, METRIC_HELP, stopReasonText } from '../../lib/experiments';
import { cx } from '../../lib/cx';
import { CardHeader, SectionLabel } from '../ui/Card';
import { DataSourceBadge, PartialBadge, StatusBadge } from '../ui/Badges';
import { Button } from '../ui/Button';
import { ErrorState, Notice, SkeletonRows } from '../ui/States';
import { PartialResultNotice } from '../ui/PartialResultNotice';
import { MetricTile } from '../ui/MetricTile';
import { OutcomeDonut } from '../charts/OutcomeDonut';
import { PercentileLadder } from '../analytics/PercentileLadder';
import { AdvisorPanel } from '../analytics/AdvisorPanel';
import { ReportMenu } from '../analytics/ReportMenu';

interface ResultPanelProps {
  record: ExperimentRecord;
  metrics: MetricsResponse | null;
  metricsError: ApiError | null;
  metricsLoading: boolean;
  advisor: AdvisorReport | null;
  advisorError: ApiError | null;
  advisorLoading: boolean;
  onApplySuggestion: (c: Partial<ExperimentConfig>) => void;
  applyDisabled?: boolean;
  className?: string;
}

/**
 * The finished run's measurements: a section of the run panel, not a box of
 * its own. The readings strip bleeds to the edges of the padded panel (`-mx-4`).
 */
export function ResultPanel({ record, metrics, metricsError, metricsLoading, advisor, advisorError, advisorLoading, onApplySuggestion, applyDisabled, className }: ResultPanelProps) {
  const navigate = useNavigate();
  const synthetic = record.data_source === 'synthetic';
  const partial = isPartialRecord(record);
  const m = metrics?.measured;
  const missRatio = metrics?.derived.deadline_violation_ratio;

  return (
    <section aria-label="Experiment result" className={cx('min-w-0', className)}>
      <CardHeader
        title="Result"
        subtitle={<>finished {fmtDateTime(record.finished_at)} · {fmtMs(record.config.duration_ms)} planned send window</>}
        action={
          <>
            <StatusBadge status={record.status} />
            {partial && <PartialBadge />}
            <DataSourceBadge source={record.data_source} />
            <ReportMenu experimentId={record.id} hasResult={record.has_result} />
            {record.has_result && <Button size="sm" variant="secondary" icon={ArrowUpRight} onClick={() => navigate(`/analytics?id=${record.id}`)}>Analyse</Button>}
          </>
        }
      />

      <div className="space-y-3 empty:hidden">
        {synthetic && (
          <Notice title="Synthetic preview">These numbers were simulated offline without a QNX target. They are not measurements.</Notice>
        )}
        {partial && <PartialResultNotice record={record} />}
        {record.error && (
          <Notice tone="bad" role="alert" title={<>{record.error.message} <span className="font-mono text-[13px] font-normal text-muted">({record.error.code})</span></>}>
            {typeof (record.error.details as { hint?: unknown } | null)?.hint === 'string' ? (record.error.details as { hint: string }).hint : null}
          </Notice>
        )}
        {record.warnings.length > 0 && (
          <ul className="space-y-1">
            {record.warnings.map((w, i) => (
              <li key={i} className="text-[13px] leading-snug text-warn">{w}</li>
            ))}
          </ul>
        )}
      </div>

      {!record.has_result ? (
        <p className="mt-3 text-[13.5px] text-muted">This experiment has no engine result, so no measurements are available.</p>
      ) : metricsLoading ? (
        <SkeletonRows rows={4} className="mt-4" />
      ) : metricsError || !metrics || !m ? (
        <ErrorState className="mt-4" error={metricsError ?? 'Metrics unavailable'} title="Could not load metrics" />
      ) : (
        <div className="mt-4 space-y-5">
          {/* One strip cut into pieces by hairlines */}
          <div className="-mx-4 grid grid-cols-2 gap-px border-y border-line bg-line 2xl:grid-cols-4">
            <MetricTile size="sm" className="pl-4" label="P99 latency" figure={{ value: m.latency_us.p99, kind: 'us' }} sub={`P50 ${fmtUs(m.latency_us.p50)} · max ${fmtUs(m.latency_us.max)}`} />
            <MetricTile size="sm" className="pl-4" label="Send rate · active window" figure={{ value: m.send_rate, kind: 'rate' }} sub={`target ${fmtRate(m.target_average_rate)} · overall ${metrics.derived.overall_send_rate != null ? fmtRate(metrics.derived.overall_send_rate) : 'n/a'}`} help={`${METRIC_HELP.activeRate} ${METRIC_HELP.overallRate}`} />
            <MetricTile
              size="sm" className="pl-4" label="Deadline misses" tone={m.deadline_violations > 0 ? 'warn' : 'plain'}
              figure={{ value: m.deadline_violations, kind: 'int' }}
              sub={`${fmtPct(missRatio, 2)} of received · deadline ${fmtUs(m.deadline_threshold_us)}`}
            />
            <MetricTile size="sm" className="pl-4" label="Delivered · of accepted" figure={{ value: metrics.derived.delivery_ratio, kind: 'pct2' }} sub={`${fmtInt(m.received)} of ${fmtInt(m.sent_ok)} sent OK · end-to-end ${fmtPct(endToEndRatio({ end_to_end_ratio: metrics.derived.end_to_end_ratio, received: m.received, attempted: m.attempted }), 2)} of attempted`} help={`${METRIC_HELP.delivered} ${METRIC_HELP.endToEnd}`} />
          </div>

          <div className="grid gap-x-6 gap-y-5 2xl:grid-cols-[1.25fr_1fr]">
            <div className="min-w-0">
              <SectionLabel>Latency percentiles · send → receive, guest-side</SectionLabel>
              <PercentileLadder latency={m.latency_us} deadlineUs={m.deadline_threshold_us} compact />
            </div>
            <div className="min-w-0">
              <SectionLabel>Pulse outcomes</SectionLabel>
              <OutcomeDonut breakdown={outcomeBreakdown(m)} size={140} />
            </div>
          </div>

          <div>
            <SectionLabel>Pulse accounting</SectionLabel>
            <dl className="grid grid-cols-2 gap-x-6 2xl:grid-cols-4">
              {[
                ['Attempted', m.attempted], ['Sent OK', m.sent_ok], ['Received', m.received], ['Send failed', m.send_failed],
                ['Not observed', m.not_observed_before_drain_timeout], ['Duplicates', m.duplicates], ['Peak outstanding', m.peak_outstanding_observed], ['Deadline violations', m.deadline_violations],
              ].map(([k, v]) => (
                <div key={k as string} data-row className="flex items-baseline justify-between gap-2 border-b border-line py-1.5">
                  <dt className="text-[13px] text-muted">{k}</dt>
                  <dd className="tabular text-[13.5px] font-medium text-strong">{fmtInt(v as number)}</dd>
                </div>
              ))}
            </dl>
            {metrics.derived.stop_reason && <p className="mt-2 text-[13px] text-warn">Safety stop triggered: <span className="font-mono">{metrics.derived.stop_reason}</span> ({stopReasonText(metrics.derived.stop_reason)})</p>}
          </div>
        </div>
      )}

      {record.has_result && (
        <div className="-mx-4 mt-5 border-t border-line px-4 pt-4">
          <AdvisorPanel bare advisor={advisor} loading={advisorLoading} error={advisorError} onApply={onApplySuggestion} applyDisabled={applyDisabled} limit={3} showRange={!!advisor?.operating_range} />
        </div>
      )}
    </section>
  );
}
