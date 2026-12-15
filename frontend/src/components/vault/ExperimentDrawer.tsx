import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { BarChart3, ChevronDown, Repeat, Trash2 } from 'lucide-react';
import { api, ApiError } from '../../api/client';
import { isTerminal, type AdvisorReport, type ExperimentRecord } from '../../api/types';
import { endToEndRatio, isPartialRecord, SOURCE_LABEL, wallClockMs } from '../../lib/experiments';
import { PartialResultNotice } from '../ui/PartialResultNotice';
import { fmtDateTime, fmtInt, fmtMs, fmtPct, fmtRate, fmtUs, PATTERN_LABEL } from '../../lib/format';
import { cx } from '../../lib/cx';
import type { LabLocationState } from '../../pages/ExperimentLab';
import { Drawer } from '../ui/Overlay';
import { Button } from '../ui/Button';
import { DataSourceBadge, PartialBadge, StatusBadge } from '../ui/Badges';
import { SectionLabel } from '../ui/Card';
import { Notice } from '../ui/States';
import { Divider } from '../layout/Page';
import { ReportMenu } from '../analytics/ReportMenu';
import { MK, leave } from '../../motion/kit';
import { usePresence } from '../../motion/presence';
import { ReplayPanel } from './ReplayPanel';

/** Key/value rows split by hairlines. */
function Rows({ rows, columns }: { rows: [string, ReactNode][]; columns?: boolean }) {
  return (
    <dl className={cx('grid grid-cols-1 gap-x-8 text-[13.5px]', columns && 'sm:grid-cols-2')}>
      {rows.map(([k, v]) => (
        <div key={k} className="flex items-baseline justify-between gap-3 border-b border-line py-[7px]">
          <dt className="shrink-0 text-muted">{k}</dt>
          <dd className="tabular min-w-0 truncate text-right text-strong">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The recorded timeline opens under its switch and leaves quickly. */
function ReplayReveal({ open, experimentId }: { open: boolean; experimentId: string }) {
  const { mounted, ref } = usePresence<HTMLDivElement>(
    open,
    (el) => { el.animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: MK.out, fill: 'backwards' }); },
    (el) => leave([el]),
  );
  if (!mounted) return null;
  return <div ref={ref} className="pt-2"><ReplayPanel experimentId={experimentId} /></div>;
}

export function ExperimentDrawer({ record, onClose, onDelete }: {
  record: ExperimentRecord | null;
  onClose: () => void;
  onDelete: (r: ExperimentRecord) => void;
}) {
  const navigate = useNavigate();
  const [replayFor, setReplayFor] = useState<string | null>(null);
  const [advisor, setAdvisor] = useState<{ id: string; data: AdvisorReport | null; error: ApiError | null } | null>(null);

  const id = record?.id ?? null;
  const hasResult = !!record?.has_result;
  useEffect(() => {
    if (!id || !hasResult) return undefined;
    const ctrl = new AbortController();
    api.advisor(id, ctrl.signal).then(
      (data) => setAdvisor({ id, data, error: null }),
      (e: unknown) => { if ((e as Error)?.name !== 'AbortError') setAdvisor({ id, data: null, error: e instanceof ApiError ? e : new ApiError(0, 'unknown', String(e)) }); },
    );
    return () => ctrl.abort();
  }, [id, hasResult]);

  const r = record;
  const adv = advisor && advisor.id === id ? advisor : null;
  const showReplay = !!r && replayFor === r.id;
  const active = r ? !isTerminal(r.status) : false;

  const rerun = () => {
    if (!r) return;
    const state: LabLocationState = { rerun: { name: r.name, config: r.config, execution_mode: r.execution_mode, scenario_id: r.scenario_id, sourceId: r.id } };
    navigate('/lab', { state });
  };

  return (
    <Drawer
      open={!!r}
      onClose={onClose}
      title={r?.name ?? ''}
      subtitle={r ? <span className="font-mono">{r.id}</span> : undefined}
      footer={
        r && (
          <div className="flex flex-wrap items-center gap-2">
            {r.has_result && <Button variant="primary" icon={BarChart3} onClick={() => navigate(`/analytics?id=${r.id}`)}>View analytics</Button>}
            <Button variant="secondary" icon={Repeat} onClick={rerun} title="Opens the Lab pre-filled; starting creates a new experiment">Re-run</Button>
            <ReportMenu experimentId={r.id} hasResult={r.has_result} size="md" align="right" label="Reports" placement="up" />
            {/* Far from the row that opened this window, so a double click cannot land on it. */}
            <Button variant="danger" icon={Trash2} className="ml-auto" onClick={() => onDelete(r)} disabled={active} title={active ? 'Active experiments cannot be deleted' : undefined}>
              Delete
            </Button>
          </div>
        )
      }
    >
      {r && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            {[
              <StatusBadge key="status" status={r.status} />,
              isPartialRecord(r) && <PartialBadge key="partial" />,
              <DataSourceBadge key="source" source={r.data_source} />,
            ].filter(Boolean).map((el, i) => <Fragment key={i}>{i > 0 && <Divider className="h-3.5" />}{el}</Fragment>)}
          </div>

          {isPartialRecord(r) && <PartialResultNotice record={r} />}
          {r.error && (
            <Notice tone="bad" role="alert" title={r.error.message}>
              <span className="font-mono text-[13px]">{r.error.code}</span>
            </Notice>
          )}

          <section>
            <SectionLabel>Measurements</SectionLabel>
            {r.summary ? (
              // One surface cut into pieces by hairlines (the StatStrip look, kept as a <dl>).
              <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-panel border border-line bg-line sm:grid-cols-3">
                {[
                  ['P50', fmtUs(r.summary.latency_p50_us)],
                  ['P99', fmtUs(r.summary.latency_p99_us)],
                  ['Deadline misses', fmtInt(r.summary.deadline_violations)],
                  ['Target rate', fmtRate(r.summary.target_average_rate ?? null)],
                  ['Send rate · active window', fmtRate(r.summary.send_rate)],
                  ['Overall · configured window', r.summary.overall_send_rate != null ? fmtRate(r.summary.overall_send_rate) : isPartialRecord(r) ? 'n/a · ended early' : '—'],
                  ['Delivered · of accepted', fmtPct(r.summary.delivery_ratio, 2)],
                  ['End-to-end · of attempted', fmtPct(endToEndRatio(r.summary), 2)],
                  ['Send failures', fmtInt(r.summary.send_failed)],
                ].map(([k, v]) => (
                  <div key={k} className="relative min-w-0 bg-card px-3.5 py-3 last:col-span-2 sm:last:col-span-1">
                    <dt className="truncate text-[13px] text-muted">{k}</dt>
                    <dd className="tabular mt-0.5 text-[15px] leading-6 font-semibold text-strong">{v}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="text-[13.5px] text-muted">No engine result was recorded for this experiment.</p>
            )}
          </section>

          <section>
            <SectionLabel className="mb-0.5">Configuration</SectionLabel>
            <Rows
              columns
              rows={[
                ['Pattern', PATTERN_LABEL[r.config.pattern] ?? r.config.pattern],
                ['Rate', fmtRate(r.config.rate)],
                ['Duration', fmtMs(r.config.duration_ms)],
                ['Deadline', fmtUs(r.config.deadline_us)],
                ['Pulse priority', String(r.config.pulse_priority)],
                ['Receiver delay', fmtUs(r.config.receiver_delay_us)],
                ['Drain timeout', fmtMs(r.config.drain_timeout_ms)],
                ['Interval', fmtMs(r.config.interval_ms)],
                ['Execution', SOURCE_LABEL[r.data_source]],
                ['Scenario', r.scenario_id ?? 'Custom'],
              ]}
            />
          </section>

          <section>
            <SectionLabel className="mb-0.5">Timeline</SectionLabel>
            <Rows
              rows={[
                ['Created', fmtDateTime(r.created_at)],
                ['Started', fmtDateTime(r.started_at)],
                ['Finished', fmtDateTime(r.finished_at)],
                ['Wall-clock', fmtMs(wallClockMs(r))],
                ...(r.engine_version ? [['Engine', <span key="engine" className="font-mono text-[13px]">{r.engine_version} · exit {r.engine_exit_code ?? '—'}</span>] as [string, ReactNode]] : []),
              ]}
            />
          </section>

          {r.warnings.length > 0 && (
            <section>
              <SectionLabel>Warnings</SectionLabel>
              <ul className="space-y-1">
                {r.warnings.map((w) => <li key={w} className="text-[13.5px] leading-snug text-warn">{w}</li>)}
              </ul>
            </section>
          )}

          {r.has_result && (
            <section>
              <SectionLabel className="mb-0.5">Advisor summary</SectionLabel>
              {!adv ? (
                <p className="text-[13.5px] text-muted">Loading rule-based recommendations…</p>
              ) : adv.error || !adv.data ? (
                <p className="text-[13.5px] text-muted">Advisor unavailable{adv.error ? `: ${adv.error.message}` : ''}.</p>
              ) : adv.data.recommendations.length === 0 ? (
                <p className="text-[13.5px] text-muted">No recommendations for this run.</p>
              ) : (
                <ul className="text-[13.5px]">
                  {adv.data.recommendations.slice(0, 3).map((rec) => (
                    <li key={rec.id} className="flex items-baseline justify-between gap-3 border-b border-line py-[7px]">
                      <span className="min-w-0 text-strong">{rec.title}</span>
                      <span className={cx('shrink-0 capitalize', rec.severity === 'high' ? 'text-bad' : rec.severity === 'medium' ? 'text-warn' : 'text-muted')}>{rec.severity}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {r.has_result && (
            <section>
              <button
                type="button"
                aria-expanded={showReplay}
                onClick={() => setReplayFor(showReplay ? null : r.id)}
                className="-mx-2 flex h-[33px] w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-ctl px-2 text-left text-[13.5px] font-medium text-strong transition-colors hover:bg-hover"
              >
                Replay recorded timeline
                <ChevronDown className={cx('size-4 text-quiet transition-transform', showReplay && 'rotate-180')} strokeWidth={1.75} aria-hidden />
              </button>
              <ReplayReveal open={showReplay} experimentId={r.id} />
            </section>
          )}
        </div>
      )}
    </Drawer>
  );
}
