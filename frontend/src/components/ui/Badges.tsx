import { Cpu, FlaskConical, PieChart } from 'lucide-react';
import type { ReactNode } from 'react';
import type { DataSource, ExecutionMode, ExperimentStatus } from '../../api/types';
import { cx } from '../../lib/cx';

export function Pill({ children, className, title }: { children: ReactNode; className?: string; title?: string }) {
  return (
    <span
      title={title}
      className={cx(
        'inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[12px] leading-none font-medium whitespace-nowrap ring-1 ring-inset',
        className ?? 'bg-white/60 text-muted ring-plum/10',
      )}
    >
      {children}
    </span>
  );
}

/**
 * Experiment states. Each has its own hue *and* label, so state is never
 * conveyed by colour alone. Cancelled uses the warning hue because its result
 * (if any) is partial. A safety stop is partial too, but it was the engine's
 * own safety mechanism that ended the run, so its dot carries the failure hue.
 */
const STATUS: Record<ExperimentStatus, { label: string; cls: string; dot: string; live?: boolean }> = {
  queued: { label: 'Queued', cls: 'bg-white/60 text-plum/80 ring-plum/10', dot: 'bg-subtle' },
  running: { label: 'Running', cls: 'bg-sky-50 text-sky-700 ring-sky/25', dot: 'bg-sky', live: true },
  completed: { label: 'Completed', cls: 'bg-mint-50 text-mint-700 ring-mint/25', dot: 'bg-mint' },
  safety_stopped: { label: 'Safety stop', cls: 'bg-gold-50 text-gold-800 ring-gold/40', dot: 'bg-rose' },
  failed: { label: 'Failed', cls: 'bg-rose-50 text-rose-700 ring-rose/25', dot: 'bg-rose' },
  cancelled: { label: 'Cancelled', cls: 'bg-gold-50 text-gold-800 ring-gold/40', dot: 'bg-gold' },
};

export function StatusBadge({ status, className }: { status: ExperimentStatus; className?: string }) {
  const s = STATUS[status];
  return (
    <Pill className={cx(s.cls, className)}>
      <span className="relative inline-flex size-1.5" aria-hidden>
        {s.live && <span className={cx('absolute inset-0 rounded-full animate-pulse-dot', s.dot)} />}
        <span className={cx('relative size-1.5 rounded-full', s.dot)} />
      </span>
      {s.label}
    </Pill>
  );
}

export function PartialBadge({ className }: { className?: string }) {
  return (
    <Pill className={cx('bg-white/80 text-gold-800 ring-gold/50', className)} title="The run stopped before its planned send window ended; figures cover only the pulses sent before it stopped.">
      <PieChart className="size-3" aria-hidden strokeWidth={2.4} />
      Partial result
    </Pill>
  );
}

/**
 * Identifies where numbers came from. Synthetic data is always labelled as
 * "not QNX data"; it must never be mistaken for a measurement.
 */
export function DataSourceBadge({
  source,
  compact,
  className,
}: {
  source: DataSource | ExecutionMode;
  compact?: boolean;
  className?: string;
}) {
  const real = source === 'qnx_native_engine' || source === 'qnx';
  if (real) {
    return (
      <Pill className={cx('bg-mint-50 text-mint-700 ring-mint/25', className)} title="Measured by the native engine on the QNX guest">
        <Cpu className="size-3" aria-hidden strokeWidth={2.4} />
        {compact ? 'QNX' : 'Real QNX'}
      </Pill>
    );
  }
  return (
    <Pill
      className={cx('bg-gold-50 text-gold-800 ring-gold/60', className)}
      title="Simulated offline preview. Not a QNX measurement."
    >
      <FlaskConical className="size-3" aria-hidden strokeWidth={2.4} />
      {compact ? 'Synthetic' : 'Synthetic preview · not QNX data'}
    </Pill>
  );
}
