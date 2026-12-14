import { motion, useReducedMotion } from 'framer-motion';
import { Check, WifiOff } from 'lucide-react';
import type { ExperimentRecord, ExperimentStatus, MeasuredMetrics, ProgressData } from '../../api/types';
import type { ConnectionState } from '../../api/useExperimentStream';
import { fmtMs } from '../../lib/format';
import { cx } from '../../lib/cx';
import { ProgressBar } from '../ui/Controls';
import { InfoTip } from '../ui/InfoTip';
import { HeartbeatWave } from '../ui/HeartbeatWave';
import { AnimatedFigure } from '../motion/AnimatedNumber';
import { LiveActivityChart, OutstandingSparkline } from '../charts/LiveActivityChart';
import { maxRelativeGap } from '../../lib/progress';
import { SeriesLegend } from '../charts/LatencyTrendChart';
import { SERIES } from '../charts/chartTheme';

const CONN: Record<ConnectionState, { label: string; dot: string; live?: boolean }> = {
  idle: { label: 'Not connected', dot: 'bg-white/40' },
  connecting: { label: 'Connecting…', dot: 'bg-sky' },
  open: { label: 'Live stream', dot: 'bg-[#7ff0dc]', live: true },
  reconnecting: { label: 'Reconnecting…', dot: 'bg-gold' },
  lost: { label: 'Stream lost', dot: 'bg-rose' },
  ended: { label: 'Stream complete', dot: 'bg-white/50' },
};

const STATUS_HEAD: Partial<Record<ExperimentStatus, string>> = {
  queued: 'QUEUED ON THE GUEST',
  running: 'MEASURING ON QNX',
  completed: 'MEASUREMENT COMPLETE',
  safety_stopped: 'SAFETY STOP · PARTIAL RESULT',
  cancelled: 'CANCELLED · PARTIAL RESULT',
  failed: 'RUN FAILED',
};

function Readout({ label, value, color, warn }: { label: string; value: number | null | undefined; color: string; warn?: boolean }) {
  return (
    <div className="min-w-0 border-plum/[0.07] px-4 py-3 [&:nth-child(even)]:border-l [&:nth-child(n+3)]:border-t">
      <p className="flex items-center gap-1.5 text-[12px] whitespace-nowrap text-muted"><span className="h-2.5 w-[3px] rounded-full" style={{ background: color }} aria-hidden />{label}</p>
      <p className={cx('numeral mt-1 text-[22px] leading-7', warn ? 'text-rose-700' : 'text-plum')}>
        <AnimatedFigure value={value} kind="int" countUp={false} duration={0.4} />
      </p>
    </div>
  );
}

/**
 * Live progress for the selected run, drawn as an instrument panel. Every
 * number comes from engine progress events (or, once finished, the stored
 * result); nothing is simulated. The heartbeat is decoration and only moves
 * while the backend reports the run as active.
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
  const reduce = useReducedMotion();
  const conn = CONN[connection];
  const duration = record?.config.duration_ms ?? null;
  const fraction = latest && duration ? Math.min(1, latest.elapsed_ms / duration) : null;
  const finished = status === 'completed' || status === 'safety_stopped' || status === 'failed' || status === 'cancelled';
  const progressValue = finished && status === 'completed' ? 1 : fraction;
  const running = status === 'running' || status === 'queued';
  const coincide = progress.length > 1 && maxRelativeGap(progress) < 0.002;

  if (!record) {
    return (
      <div className="glass-ink relative overflow-hidden rounded-[1.4rem] px-5 py-6 text-white">
        <p className="eyebrow !text-white/60">INSTRUMENT · STANDBY</p>
        <HeartbeatWave className="mt-3 h-12 w-full opacity-50 [filter:brightness(2.4)_saturate(0.3)]" draw={false} />
        <p className="mt-3 text-[16px] font-semibold">Ready to run</p>
        <p className="mt-1 max-w-xs text-[13px] leading-relaxed text-white/70">Progress streams here from the engine once an experiment starts. Nothing is simulated in the browser.</p>
      </div>
    );
  }

  const counters = final
    ? { attempted: final.attempted, sent: final.sent_ok, received: final.received, failed: final.send_failed }
    : { attempted: latest?.attempted, sent: latest?.sent_ok, received: latest?.received, failed: latest?.send_failed };

  return (
    <div>
      {/* Layer 1: ink readout */}
      <div className={cx('glass-ink relative overflow-hidden rounded-[1.4rem] p-5 text-white', status === 'cancelled' || status === 'failed' || status === 'safety_stopped' ? 'ring-2 ring-gold/70' : '')}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="eyebrow !text-white/65">{status ? STATUS_HEAD[status] ?? status : 'Live monitoring'}</p>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/12 px-2.5 py-1 text-[12px] font-medium text-white/90 ring-1 ring-white/15" role="status">
            {connection === 'lost' ? <WifiOff className="size-3.5" aria-hidden /> : (
              <span className="relative inline-flex size-2">
                {conn.live && <span className={cx('absolute inset-0 animate-pulse-dot rounded-full', conn.dot)} />}
                <span className={cx('relative size-2 rounded-full', conn.dot)} />
              </span>
            )}
            {conn.label}
          </span>
        </div>

        <div className="mt-3 flex items-end justify-between gap-3">
          <p className="numeral text-[52px] leading-none">
            {status === 'completed' ? (
              <span className="inline-flex items-center gap-3">
                <motion.span
                  initial={reduce ? false : { scale: 0.5, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 380, damping: 22 }}
                  className="grid size-11 place-items-center rounded-full bg-white text-[#4b3bc0] shadow-[0_0_0_6px_rgb(255_255_255/0.15)]"
                  aria-hidden
                >
                  <Check className="size-6" strokeWidth={3} />
                </motion.span>
                <AnimatedFigure value={1} kind="pct" countUp={false} duration={0.45} />
              </span>
            ) : progressValue !== null ? (
              <AnimatedFigure value={progressValue} kind="pct" countUp={false} duration={0.45} />
            ) : (
              <span className="text-[30px] text-white/70">{status === 'queued' ? 'Queued' : '—'}</span>
            )}
          </p>
          {running && <HeartbeatWave className="mb-1 h-10 w-32 [filter:brightness(2.2)_saturate(0.4)]" live draw={false} />}
        </div>

        <div className="mt-4">
          <ProgressBar
            inverse
            label="Experiment progress"
            value={progressValue}
            tone={status === 'completed' ? 'data' : status === 'cancelled' || status === 'failed' || status === 'safety_stopped' ? 'warn' : 'brand'}
            indeterminate={!finished && (status === 'queued' || (status === 'running' && !latest) || latest?.phase === 'draining')}
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[12px] text-white/75">
            <span>{latest ? fmtMs(latest.elapsed_ms) : '—'}{duration ? ` / ${fmtMs(duration)} send window` : ''}</span>
            {latest && !finished && <span className="rounded-full bg-white/15 px-2 py-0.5 font-sans text-[11.5px] text-white">{latest.phase}</span>}
          </div>
        </div>
        {latest?.phase === 'draining' && <p className="mt-2 text-[12px] text-white/75">Send window finished; waiting for outstanding pulses (drain timeout).</p>}
        {status === 'cancelled' && <p className="mt-2 text-[12px] text-[#ffe2a3]">Cancelled before the planned send window ended; counters are partial.</p>}
        {status === 'safety_stopped' && <p className="mt-2 text-[12px] text-[#ffe2a3]">The engine’s safety mechanism ended the send window early; counters are partial. The result below names the stop reason.</p>}
      </div>

      {/* Layer 2: counters */}
      <div className="mt-3 grid grid-cols-2 rounded-[1.1rem] bg-white/60 ring-1 ring-plum/[0.06]">
        <Readout label="Attempted" value={counters.attempted} color="#8A8398" />
        <Readout label="Sent OK" value={counters.sent} color={SERIES.sent} />
        <Readout label="Received" value={counters.received} color={SERIES.received} />
        <Readout label="Send failed" value={counters.failed} color="#D93A66" warn={!!counters.failed} />
      </div>

      {/* Layer 3: activity */}
      <div className="mt-5 flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[13px] font-semibold text-plum">
          Pulse activity <span className="font-normal text-muted">· cumulative pulses</span>
          <InfoTip label="About live activity">Cumulative counters from engine progress events (about every 500 ms). Live latency is not streamed by the API; latency statistics appear when the result arrives.</InfoTip>
        </p>
        <SeriesLegend items={[{ label: 'Sent OK', color: SERIES.sent }, { label: 'Received', color: SERIES.received, kind: 'dashed' }]} />
      </div>
      <div className="mt-2 h-[176px]">
        {progress.length > 0 ? (
          <LiveActivityChart progress={progress} />
        ) : (
          <div className="grid h-full place-items-center rounded-2xl border border-dashed border-plum/15 text-center text-[12.5px] text-muted">
            {finished ? 'No progress events were recorded for this run.' : 'Waiting for the first engine progress event…'}
          </div>
        )}
      </div>
      {coincide && <p className="mt-1 text-[12px] text-muted">The lines coincide: every sent pulse had been received at each sample.</p>}

      <div className="mt-3 flex items-center gap-3 rounded-2xl bg-white/55 px-3.5 py-2 ring-1 ring-plum/[0.06]">
        <div className="h-9 flex-1">{progress.length > 1 && <OutstandingSparkline progress={progress} />}</div>
        <div className="text-right">
          <p className="font-mono text-[14px] font-medium text-plum"><AnimatedFigure value={latest?.outstanding} kind="int" countUp={false} duration={0.3} /></p>
          <p className="flex items-center justify-end gap-1 text-[11.5px] text-muted">
            outstanding now
            <InfoTip label="About outstanding pulses">Sent OK minus received, as observed by the engine. Not kernel queue occupancy.</InfoTip>
          </p>
        </div>
      </div>
    </div>
  );
}
