import { TriangleExclamationPoint } from 'lucide-react';
import type { ExperimentRecord } from '../../api/types';
import { stopReasonText } from '../../lib/experiments';
import { fmtMs } from '../../lib/format';
import { Notice } from './States';

/**
 * Explains why a result is partial. A safety stop gets its own title and
 * reason so it is never read as an ordinary completed run.
 */
export function PartialResultNotice({ record, className }: { record: ExperimentRecord; className?: string }) {
  const window = fmtMs(record.config.duration_ms);
  if (record.status === 'safety_stopped') {
    const reason = record.summary?.stop_reason;
    return (
      <Notice icon={TriangleExclamationPoint} title="Safety stop: not a normal completion" className={className}>
        The engine’s safety mechanism ended this run before its planned {window} send window finished
        {reason && <> (<span className="font-mono text-[12px]">{reason}</span>: {stopReasonText(reason)})</>}.
        Figures cover only the pulses sent before the stop and are not directly comparable with complete runs.
      </Notice>
    );
  }
  return (
    <Notice icon={TriangleExclamationPoint} title="Partial result" className={className}>
      This run was {record.status} before its planned {window} send window ended. Figures cover only the pulses sent
      before it stopped and are not directly comparable with complete runs.
    </Notice>
  );
}
