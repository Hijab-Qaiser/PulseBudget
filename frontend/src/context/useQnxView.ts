// Presentation of the backend-verified QNX connection level: plain words, and
// one of three inks (fine, needs attention, broken).
import { useSystemStatus, type QnxLevel } from './SystemStatus';

export interface LevelView {
  label: string;
  /** Text colour class for the label. */
  cls: string;
}

const VIEW: Record<QnxLevel | 'backend_offline', LevelView> = {
  connected: { label: 'QNX connected', cls: 'text-ink' },
  checking: { label: 'Checking QNX…', cls: 'text-muted' },
  not_configured: { label: 'QNX not configured', cls: 'text-warn' },
  disconnected: { label: 'QNX disconnected', cls: 'text-bad' },
  unknown: { label: 'QNX status unknown', cls: 'text-muted' },
  backend_offline: { label: 'Backend offline', cls: 'text-bad' },
};

export function useQnxView(): LevelView & { level: QnxLevel | 'backend_offline' } {
  const { qnxLevel, healthError, health } = useSystemStatus();
  const level = !health && healthError ? 'backend_offline' : qnxLevel;
  return { ...VIEW[level], level };
}
