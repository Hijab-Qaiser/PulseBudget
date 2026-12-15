import type { ReactNode } from 'react';
import type { ExperimentRecord, ExperimentStatus, MeasuredMetrics, ProgressData } from '../../api/types';
import type { ConnectionState } from '../../api/useExperimentStream';
import { fmtMs } from '../../lib/format';
import { cx } from '../../lib/cx';
import { ProgressBar } from '../ui/Controls';
import { InfoTip } from '../ui/InfoTip';
import { AnimatedFigure } from '../motion/AnimatedNumber';
import { LiveActivityChart, OutstandingSparkline } from '../charts/LiveActivityChart';
import { maxRelativeGap } from '../../lib/progress';
import { SERIES } from '../charts/chartTheme';

const CONN: Record<ConnectionState, string> = {
  idle: 'Not connected',
  connecting: 'Connecting…',
  open: 'Live stream',
  reconnecting: 'Reconnecting…',
  lost: 'Stream lost',
  ended: 'Stream complete',
};

const STATUS_HEAD: Partial<Record<ExperimentStatus, string>> = {
  queued: 'QUEUED ON THE GUEST',
  running: 'MEASURING ON QNX',
  completed: 'MEASUREMENT COMPLETE',
  safety_stopped: 'SAFETY STOP · PARTIAL RESULT',
  cancelled: 'CANCELLED · PARTIAL RESULT',
  failed: 'RUN FAILED',
};

/** One reading in the strip: a label and a quiet number that rolls when it changes. */
function Readout({ label, warn, children }: { label: string; warn?: boolean; children: ReactNode }) {
  return (
    <div data-row className="min-w-0 bg-card px-4 py-3">
      <p className="truncate text-[13px] text-muted">{label}</p>
      <p className={cx('mt-0.5 text-[18px] leading-7 font-semibold tracking-[-0.01em]', warn ? 'text-bad' : 'text-strong')}>{children}</p>
    </div>
  );
}

/** A small chart key: a short stroke in the series colour beside its name. */
function Key({ label, color, dashed }: { label: string; color: string; dashed?: boolean }) {
  return (
    <li className="flex items-center gap-1.5">
      <span className="inline-block w-3.5" style={{ borderTop: `1.75px ${dashed ? 'dashed' : 'solid'} ${color}` }} aria-hidden />
      {label}
    </li>
  );
}

/**
 * Live progress for the selected run. Every number comes from engine progress
 * events (or, once finished, the stored result); nothing is simulated.
 * Sections bleed to the edges of the padded panel they sit in (`-mx-4`).
 */
export function LiveMonitor({ record, status, connection, progress, latest, final }: {
  record: ExperimentRecord | null;
  status: ExperimentStatus | null;
  connection: ConnectionState;
  progress: ProgressData[];
  latest: ProgressData | null;
  /** Final engine counters, when the result has been loaded. */
  final?: MeasuredMetrics | null;
}) {
  const duration = record?.config.duration_ms ?? null;
  const fraction = latest && duration ? Math.min(1, latest.elapsed_ms / duration) : null;
  const finished = status === 'completed' || status === 'safety_stopped' || status === 'failed' || status === 'cancelled';
  const stopped = status === 'cancelled' || status === 'failed' || status === 'safety_stopped';
  const progressValue = finished && status === 'completed' ? 1 : fraction;
  const coincide = progress.length > 1 && maxRelativeGap(progress) < 0.002;

  if (!record) {
    return (
      <p className="text-[13.5px] leading-relaxed text-muted">
        <span className="font-medium text-ink">Ready to run.</span> One experiment at a time; nothing starts on its own. Progress streams here from the engine once an experiment starts. Nothing is simulated in the browser.
      </p>
    );
  }

  const counters = final
    ? { attempted: final.attempted, sent: final.sent_ok, received: final.received, failed: final.send_failed }
    : { attempted: latest?.attempted, sent: latest?.sent_ok, received: latest?.received, failed: latest?.send_failed };

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className={cx('text-[13px] font-medium tracking-[0.02em]', stopped ? 'text-warn' : 'text-ink')}>{status ? STATUS_HEAD[status] ?? status : 'Live monitoring'}</p>
        <span className={cx('text-[13px]', connection === 'lost' ? 'text-warn' : 'text-muted')} role="status">{CONN[connection]}</span>
      </div>

      <div className="mt-2.5">
        <ProgressBar
          label="Experiment progress"
          value={progressValue}
          tone={stopped ? 'warn' : 'brand'}
          indeterminate={!finished && (status === 'queued' || (status === 'running' && !latest) || latest?.phase === 'draining')}
        />
        <div className="tabular mt-2 flex flex-wrap items-center justify-between gap-2 text-[13px] text-muted">
          <span>{latest ? fmtMs(latest.elapsed_ms) : '—'}{duration ? ` / ${fmtMs(duration)} send window` : ''}</span>
          {latest && !finished && <span className="text-ink">{latest.phase}</span>}
        </div>
      </div>
      {latest?.phase === 'draining' && <p className="mt-2 text-[13px] text-muted">Send window finished; waiting for outstanding pulses (drain timeout).</p>}
      {status === 'cancelled' && <p className="mt-2 text-[13px] text-warn">Cancelled before the planned send window ended; counters are partial.</p>}
      {status === 'safety_stopped' && <p className="mt-2 text-[13px] text-warn">The engine’s safety mechanism ended the send window early; counters are partial. The result below names the stop reason.</p>}

      {/* One strip cut into pieces by hairlines */}
      <div className="-mx-4 mt-4 grid grid-cols-2 gap-px border-y border-line bg-line sm:grid-cols-3 2xl:grid-cols-5">
        <Readout label="Progress">
          {progressValue !== null ? <AnimatedFigure value={progressValue} kind="pct" /> : <span className="text-muted">{status === 'queued' ? 'Queued' : '—'}</span>}
        </Readout>
        <Readout label="Attempted"><AnimatedFigure value={counters.attempted} kind="int" /></Readout>
        <Readout label="Sent OK"><AnimatedFigure value={counters.sent} kind="int" /></Readout>
        <Readout label="Received"><AnimatedFigure value={counters.received} kind="int" /></Readout>
        <Readout label="Send failed" warn={!!counters.failed}><AnimatedFigure value={counters.failed} kind="int" /></Readout>
        {/* keeps the grid whole while it wraps */}
        <div className="bg-card 2xl:hidden" aria-hidden />
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p className="flex items-center gap-1.5 text-[13.5px] font-medium text-strong">
          Pulse activity <span className="font-normal text-muted">· cumulative pulses</span>
          <InfoTip label="About live activity">Cumulative counters from engine progress events (about every 500 ms). Live latency is not streamed by the API; latency statistics appear when the result arrives.</InfoTip>
        </p>
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted" aria-label="Legend">
          <Key label="Sent OK" color={SERIES.sent} />
          <Key label="Received" color={SERIES.received} dashed />
        </ul>
      </div>
      <div className="mt-2 h-[184px]">
        {progress.length > 0 ? (
          <LiveActivityChart progress={progress} />
        ) : (
          <p className="grid h-full place-items-center text-center text-[13.5px] text-muted">
            {finished ? 'No progress events were recorded for this run.' : 'Waiting for the first engine progress event…'}
          </p>
        )}
      </div>
      {coincide && <p className="mt-1 text-[13px] text-muted">The lines coincide: every sent pulse had been received at each sample.</p>}

      <div className="mt-3 flex items-center gap-4 border-t border-line pt-3">
        <p className="flex shrink-0 items-center gap-1.5 text-[13px] text-muted">
          Outstanding now
          <InfoTip label="About outstanding pulses">Sent OK minus received, as observed by the engine. Not kernel queue occupancy.</InfoTip>
        </p>
        <div className="h-8 min-w-0 flex-1">{progress.length > 1 && <OutstandingSparkline progress={progress} />}</div>
        <p className="shrink-0 text-right text-[15px] font-semibold text-strong"><AnimatedFigure value={latest?.outstanding} kind="int" /></p>
      </div>
    </div>
  );
}
