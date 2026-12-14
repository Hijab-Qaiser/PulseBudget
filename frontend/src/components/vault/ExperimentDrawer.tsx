import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BarChart3, ChevronDown, History, Repeat, Trash2, TriangleExclamationPoint } from 'lucide-react';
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
import { ReportMenu } from '../analytics/ReportMenu';
import { ReplayPanel } from './ReplayPanel';

const SEVERITY_DOT = { high: 'bg-rose', medium: 'bg-coral', low: 'bg-gold', info: 'bg-sky' } as const;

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
            <Button variant="ghost" icon={Trash2} className="ml-auto text-rose-700 hover:bg-rose-50" onClick={() => onDelete(r)} disabled={active} title={active ? 'Active experiments cannot be deleted' : undefined}>
              Delete
            </Button>
          </div>
        )
      }
    >
      {r && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={r.status} />
            {isPartialRecord(r) && <PartialBadge />}
            <DataSourceBadge source={r.data_source} />
          </div>

          {isPartialRecord(r) && <PartialResultNotice record={r} />}
          {r.error && (
            <Notice tone="rose" role="alert" title={r.error.message}>
              <span className="font-mono text-[12px]">{r.error.code}</span>
            </Notice>
          )}

          <section>
            <SectionLabel>Measurements</SectionLabel>
            {r.summary ? (
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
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
                  <div key={k} className="rounded-tile border border-line-soft bg-cream/50 px-3 py-2.5">
                    <dt className="text-[12px] text-muted">{k}</dt>
                    <dd className="tabular mt-0.5 font-mono text-[15px] font-semibold text-plum">{v}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="text-[13px] text-muted">No engine result was recorded for this experiment.</p>
            )}
          </section>

          <section>
            <SectionLabel>Configuration</SectionLabel>
            <dl className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
              {[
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
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3 border-b border-line-soft py-1.5 text-[13px]">
                  <dt className="text-muted">{k}</dt>
                  <dd className="tabular truncate text-right font-medium text-plum">{v}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section>
            <SectionLabel>Timeline</SectionLabel>
            <ol className="space-y-1.5 text-[13px]">
              <li className="flex justify-between gap-3"><span className="text-muted">Created</span><span className="tabular text-plum">{fmtDateTime(r.created_at)}</span></li>
              <li className="flex justify-between gap-3"><span className="text-muted">Started</span><span className="tabular text-plum">{fmtDateTime(r.started_at)}</span></li>
              <li className="flex justify-between gap-3"><span className="text-muted">Finished</span><span className="tabular text-plum">{fmtDateTime(r.finished_at)}</span></li>
              <li className="flex justify-between gap-3"><span className="text-muted">Wall-clock</span><span className="tabular text-plum">{fmtMs(wallClockMs(r))}</span></li>
              {r.engine_version && <li className="flex justify-between gap-3"><span className="text-muted">Engine</span><span className="font-mono text-plum">{r.engine_version} · exit {r.engine_exit_code ?? '—'}</span></li>}
            </ol>
          </section>

          {r.warnings.length > 0 && (
            <section>
              <SectionLabel>Warnings</SectionLabel>
              <ul className="space-y-1">
                {r.warnings.map((w) => <li key={w} className="flex items-start gap-1.5 text-[12.5px] text-gold-800"><TriangleExclamationPoint className="mt-0.5 size-3.5 shrink-0" aria-hidden />{w}</li>)}
              </ul>
            </section>
          )}

          {r.has_result && (
            <section>
              <SectionLabel>Advisor summary</SectionLabel>
              {!adv ? (
                <p className="text-[13px] text-muted">Loading rule-based recommendations…</p>
              ) : adv.error || !adv.data ? (
                <p className="text-[13px] text-muted">Advisor unavailable{adv.error ? `: ${adv.error.message}` : ''}.</p>
              ) : adv.data.recommendations.length === 0 ? (
                <p className="text-[13px] text-muted">No recommendations for this run.</p>
              ) : (
                <ul className="space-y-1.5">
                  {adv.data.recommendations.slice(0, 3).map((rec) => (
                    <li key={rec.id} className="flex items-start gap-2 text-[13px] text-plum">
                      <span className={cx('mt-[7px] size-1.5 shrink-0 rounded-full', SEVERITY_DOT[rec.severity])} aria-hidden />
                      <span><span className="font-medium">{rec.title}</span> <span className="text-[12px] text-subtle capitalize">· {rec.severity}</span></span>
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
                className="flex w-full items-center justify-between gap-3 rounded-tile border border-line px-4 py-3 text-left text-[13.5px] font-medium text-plum transition-colors hover:bg-plum/[0.02]"
              >
                <span className="flex items-center gap-2"><History className="size-4 text-lavender-700" aria-hidden /> Replay recorded timeline</span>
                <ChevronDown className={cx('size-4 text-subtle transition-transform', showReplay && 'rotate-180')} aria-hidden />
              </button>
              {showReplay && <div className="mt-3"><ReplayPanel experimentId={r.id} /></div>}
            </section>
          )}
        </div>
      )}
    </Drawer>
  );
}
