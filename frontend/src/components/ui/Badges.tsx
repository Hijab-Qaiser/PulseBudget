import type { ReactNode } from 'react';
import type { DataSource, ExecutionMode, ExperimentStatus } from '../../api/types';
import { cx } from '../../lib/cx';

/** A plain inline label. Lists carry no coloured badges: state is a word, in one of three inks at most. */
export function Pill({ children, className, title }: { children: ReactNode; className?: string; title?: string }) {
  return (
    <span title={title} className={cx('inline-flex items-center gap-1.5 text-[13.5px] leading-none whitespace-nowrap', className ?? 'text-muted')}>
      {children}
    </span>
  );
}

/**
 * Experiment states, as plain words. Only the states that need attention take
 * a colour: a failure, and results that cover part of a run.
 */
const STATUS: Record<ExperimentStatus, { label: string; cls: string }> = {
  queued: { label: 'Queued', cls: 'text-muted' },
  running: { label: 'Running', cls: 'text-strong font-medium' },
  completed: { label: 'Completed', cls: 'text-ink' },
  safety_stopped: { label: 'Safety stop', cls: 'text-warn' },
  failed: { label: 'Failed', cls: 'text-bad' },
  cancelled: { label: 'Cancelled', cls: 'text-muted' },
};

export function StatusBadge({ status, className }: { status: ExperimentStatus; className?: string }) {
  const s = STATUS[status];
  return <Pill className={cx(s.cls, className)}>{s.label}</Pill>;
}

export function PartialBadge({ className }: { className?: string }) {
  return (
    <Pill className={cx('text-warn', className)} title="The run stopped before its planned send window ended; figures cover only the pulses sent before it stopped.">
      Partial result
    </Pill>
  );
}

/**
 * Identifies where numbers came from. Synthetic data is always labelled as
 * "not QNX data"; it must never be mistaken for a measurement.
 */
export function DataSourceBadge({ source, compact, className }: { source: DataSource | ExecutionMode; compact?: boolean; className?: string }) {
  const real = source === 'qnx_native_engine' || source === 'qnx';
  if (real) {
    return <Pill className={cx('text-muted', className)} title="Measured by the native engine on the QNX guest">{compact ? 'QNX' : 'Real QNX'}</Pill>;
  }
  return (
    <Pill className={cx('text-warn', className)} title="Simulated offline preview. Not a QNX measurement.">
      {compact ? 'Synthetic' : 'Synthetic preview · not QNX data'}
    </Pill>
  );
}
