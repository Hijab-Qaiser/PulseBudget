// Shared backend + QNX connectivity state.
// * /api/health is cheap and polled every 10 s (also tracks the active experiment).
// * /api/qnx/status opens a real SSH connection, so it runs once on load and
//   then only when the user asks for a re-check. Nothing here ever reports a
//   QNX connection the backend did not verify.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, ApiError } from '../api/client';
import type { HealthResponse, QnxStatus } from '../api/types';

export type QnxLevel = 'unknown' | 'checking' | 'connected' | 'not_configured' | 'disconnected';

export interface SystemStatusValue {
  health: HealthResponse | null;
  healthError: ApiError | null;
  healthLoading: boolean;
  qnx: QnxStatus | null;
  qnxError: ApiError | null;
  qnxChecking: boolean;
  qnxLevel: QnxLevel;
  refreshHealth: () => Promise<HealthResponse | null>;
  checkQnx: () => Promise<void>;
}

const Ctx = createContext<SystemStatusValue | null>(null);

/** Connected means the backend verified reachability, the host key and authentication. */
export function qnxLevelOf(qnx: QnxStatus | null, checking: boolean, err: ApiError | null): QnxLevel {
  if (checking && !qnx) return 'checking';
  if (err && !qnx) return 'disconnected';
  if (!qnx) return 'unknown';
  if (!qnx.configured) return 'not_configured';
  if (qnx.reachable && qnx.host_key_verified && qnx.authenticated) return 'connected';
  return 'disconnected';
}

export function SystemStatusProvider({ children, pollMs = 10000 }: { children: ReactNode; pollMs?: number }) {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<ApiError | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [qnx, setQnx] = useState<QnxStatus | null>(null);
  const [qnxError, setQnxError] = useState<ApiError | null>(null);
  const [qnxChecking, setQnxChecking] = useState(false);
  const qnxInFlight = useRef(false);

  const refreshHealth = useCallback(async () => {
    try {
      const h = await api.health();
      setHealth(h);
      setHealthError(null);
      return h;
    } catch (e) {
      setHealthError(e instanceof ApiError ? e : new ApiError(0, 'unknown', String(e)));
      setHealth(null);
      return null;
    } finally {
      setHealthLoading(false);
    }
  }, []);

  const checkQnx = useCallback(async () => {
    if (qnxInFlight.current) return;
    qnxInFlight.current = true;
    setQnxChecking(true);
    try {
      setQnx(await api.qnxStatus());
      setQnxError(null);
    } catch (e) {
      setQnx(null);
      setQnxError(e instanceof ApiError ? e : new ApiError(0, 'unknown', String(e)));
    } finally {
      qnxInFlight.current = false;
      setQnxChecking(false);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const h = await refreshHealth();
      if (alive && h) await checkQnx();
    })();
    const t = setInterval(() => void refreshHealth(), pollMs);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [refreshHealth, checkQnx, pollMs]);

  const value = useMemo<SystemStatusValue>(
    () => ({
      health,
      healthError,
      healthLoading,
      qnx,
      qnxError,
      qnxChecking,
      qnxLevel: qnxLevelOf(qnx, qnxChecking, qnxError),
      refreshHealth,
      checkQnx,
    }),
    [health, healthError, healthLoading, qnx, qnxError, qnxChecking, refreshHealth, checkQnx],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSystemStatus(): SystemStatusValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSystemStatus must be used inside SystemStatusProvider');
  return v;
}
