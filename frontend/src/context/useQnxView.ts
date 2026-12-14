// Presentation of the backend-verified QNX connection level.
import { LoaderCircle, Plug, ServerOff, Settings2, Unplug, type LucideIcon } from 'lucide-react';
import { useSystemStatus, type QnxLevel } from './SystemStatus';

export interface LevelView {
  label: string;
  cls: string;
  dot: string;
  icon: LucideIcon;
  spin?: boolean;
}

const VIEW: Record<QnxLevel | 'backend_offline', LevelView> = {
  connected: { label: 'QNX connected', cls: 'bg-mint-50 text-mint-700 ring-mint/25', dot: 'bg-mint', icon: Plug },
  checking: { label: 'Checking QNX…', cls: 'bg-sky-50 text-sky-700 ring-sky/25', dot: 'bg-sky', icon: LoaderCircle, spin: true },
  not_configured: { label: 'QNX not configured', cls: 'bg-gold-50 text-gold-800 ring-gold/40', dot: 'bg-gold', icon: Settings2 },
  disconnected: { label: 'QNX disconnected', cls: 'bg-rose-50 text-rose-700 ring-rose/25', dot: 'bg-rose', icon: Unplug },
  unknown: { label: 'QNX status unknown', cls: 'bg-cream text-muted ring-line', dot: 'bg-subtle', icon: Unplug },
  backend_offline: { label: 'Backend offline', cls: 'bg-rose-50 text-rose-700 ring-rose/25', dot: 'bg-rose', icon: ServerOff },
};

export function useQnxView(): LevelView & { level: QnxLevel | 'backend_offline' } {
  const { qnxLevel, healthError, health } = useSystemStatus();
  const level = !health && healthError ? 'backend_offline' : qnxLevel;
  return { ...VIEW[level], level };
}
