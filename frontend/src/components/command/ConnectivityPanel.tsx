import { useEffect, useState, type ReactNode } from 'react';
import { Check, Minus, X } from 'lucide-react';
import { api, ApiError } from '../../api/client';
import type { DeployResult, QnxInfo } from '../../api/types';
import { useSystemStatus } from '../../context/SystemStatus';
import { useToast } from '../../context/Toast';
import { fmtDateTime, fmtNumber } from '../../lib/format';
import { cx } from '../../lib/cx';
import { Card, CardHeader } from '../ui/Card';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Skeleton } from '../ui/States';

type State = 'ok' | 'fail' | 'pending' | 'skip' | 'warn';

const INK: Record<State, string> = { ok: 'text-ink', fail: 'text-bad', warn: 'text-warn', pending: 'text-muted', skip: 'text-quiet' };

function Mark({ state }: { state: State }) {
  const cls = cx('size-3.5 shrink-0', state === 'ok' ? 'text-ok' : INK[state]);
  if (state === 'ok') return <Check className={cls} strokeWidth={2} aria-hidden />;
  if (state === 'fail') return <X className={cls} strokeWidth={2} aria-hidden />;
  return <Minus className={cls} strokeWidth={2} aria-hidden />;
}

function Row({ label, value, tone = 'ok' }: { label: string; value: ReactNode; tone?: State }) {
  return (
    <div data-row className="flex items-center justify-between gap-3 border-b border-line py-2.5 text-[13.5px] last:border-b-0">
      <dt className="text-muted">{label}</dt>
      <dd className={cx('min-w-0 truncate text-right', INK[tone])}>{value}</dd>
    </div>
  );
}

/**
 * QNX connectivity, verified by the backend: every passed step is a boolean
 * the backend returned as true. Also hosts the environment actions (re-check,
 * deploy) so they live next to the state they change.
 */
export function ConnectivityPanel({ className }: { className?: string }) {
  const toast = useToast();
  const { health, healthError, qnx, qnxError, qnxChecking, qnxLevel, checkQnx, refreshHealth } = useSystemStatus();
  const [info, setInfo] = useState<QnxInfo | null>(null);
  const [infoError, setInfoError] = useState<ApiError | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [deployResult, setDeployResult] = useState<DeployResult | null>(null);
  const [deployError, setDeployError] = useState<ApiError | null>(null);

  useEffect(() => {
    if (qnxLevel !== 'connected') return undefined;
    const ctrl = new AbortController();
    api.qnxInfo(ctrl.signal).then(
      (i) => { setInfo(i); setInfoError(null); },
      (e: unknown) => { if ((e as Error)?.name !== 'AbortError') setInfoError(e instanceof ApiError ? e : null); },
    );
    return () => ctrl.abort();
  }, [qnxLevel, qnx?.checked_at]);

  const connected = qnxLevel === 'connected';
  const busyElsewhere = !!health?.active_experiment_id;
  const shownInfo = connected ? info : null;
  const configured = !!qnx?.configured;
  const step = (v: boolean | undefined, reached: boolean): State => (qnxChecking ? 'pending' : !reached ? 'skip' : v ? 'ok' : 'fail');
  const steps: { label: string; state: State }[] = [
    { label: 'Configured', state: qnx ? (configured ? 'ok' : 'fail') : qnxChecking ? 'pending' : 'skip' },
    { label: 'Reachable', state: step(qnx?.reachable, configured) },
    { label: 'Host key', state: step(qnx?.host_key_verified, configured && !!qnx?.reachable) },
    { label: 'SSH auth', state: step(qnx?.authenticated, configured && !!qnx?.host_key_verified) },
  ];
  const passed = steps.filter((s) => s.state === 'ok').length;
  const failedStep = steps.find((s) => s.state === 'fail');
  const headline = qnxChecking ? 'Checking…' : passed === 4 ? 'Verified' : qnx && !configured ? 'Not configured' : failedStep ? `${failedStep.label} failed` : 'Not checked';
  const diagnostics = qnx?.diagnostics.filter((d) => d.level !== 'info') ?? [];

  const deploy = async () => {
    setDeploying(true);
    setDeployError(null);
    try {
      const res = await api.deploy(false);
      setDeployResult(res);
      toast({ tone: 'success', title: res.uploaded ? 'Engine deployed' : 'Engine already up to date', body: `sha256 ${res.sha256.slice(0, 12)}… verified on the guest.` });
      void checkQnx();
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError(0, 'unknown', String(e));
      setDeployResult(null);
      setDeployError(err);
      toast({ tone: 'error', title: 'Deployment failed', body: err.message });
    } finally {
      setDeploying(false);
      setConfirm(false);
    }
  };

  const details: { k: string; v: ReactNode }[] = [
    { k: 'Target', v: configured ? `${qnx?.username ?? '?'}@${qnx?.host}:${qnx?.port}` : null },
    { k: 'Round trip', v: qnx?.round_trip_ms != null ? `${fmtNumber(qnx.round_trip_ms, 0)} ms` : null },
    { k: 'QNX version', v: shownInfo ? [shownInfo.uname.sysname, shownInfo.uname.release].filter(Boolean).join(' ') : connected && !info && !infoError ? <Skeleton className="h-4 w-20" /> : null },
    { k: 'Last checked', v: qnx ? fmtDateTime(qnx.checked_at) : null },
  ];

  return (
    <Card flush className={cx('flex min-h-0 flex-col', className)} aria-label="System status">
      <CardHeader
        className="mb-0 px-5 pt-4 pb-3"
        title="QNX link"
        subtitle={<span className={failedStep ? 'text-bad' : undefined}>{headline}</span>}
        action={
          <>
            <Button size="sm" variant="ghost" loading={qnxChecking} disabled={!health} onClick={() => { void refreshHealth(); void checkQnx(); }}>Re-check</Button>
            <Button
              size="sm"
              variant="secondary"
              loading={deploying}
              disabled={!connected || busyElsewhere}
              title={!connected ? 'Requires a verified QNX connection' : busyElsewhere ? 'Unavailable while an experiment runs' : 'Uploads only if the checksum differs'}
              onClick={() => setConfirm(true)}
            >
              Deploy engine
            </Button>
          </>
        }
      />
      <div className="scroll-thin scroll-fade min-h-0 flex-1 overflow-y-auto px-5 pb-4">
        {/* The four SSH checks, in the order the backend makes them. */}
        <ol className="grid grid-cols-2 gap-x-4 gap-y-1.5 border-b border-line pb-2.5 sm:grid-cols-4" aria-label="Connection checks">
          {steps.map((s) => (
            <li key={s.label} data-row className={cx('flex items-center gap-1.5 text-[13.5px]', INK[s.state])} title={`${s.label}: ${s.state === 'ok' ? 'passed' : s.state === 'fail' ? 'failed' : s.state === 'pending' ? 'checking' : 'not checked'}`}>
              <Mark state={s.state} />
              {s.label}
            </li>
          ))}
        </ol>
        <p className="sr-only">{passed} of 4 checks passed</p>

        {!qnx && qnxError && <p className="mt-2.5 rounded-ctl bg-bad-bg px-3 py-2 text-[13.5px] text-bad" role="alert">Status check failed: {qnxError.message}</p>}
        {qnx && !configured && (
          <div className="mt-2.5 rounded-ctl bg-warn-bg px-3 py-2 text-[13.5px] leading-relaxed">
            <p className="font-semibold text-warn">No QNX guest configured</p>
            <p className="mt-0.5 text-ink">
              Set <code className="font-mono text-[13px]">PB_QNX_HOST</code>, <code className="font-mono text-[13px]">PB_QNX_USER</code> and <code className="font-mono text-[13px]">PB_SSH_KEY_PATH</code> in <code className="font-mono text-[13px]">backend/.env</code>.
            </p>
          </div>
        )}
        {diagnostics.length > 0 && (
          <ul className="mt-2.5 space-y-1.5" aria-label="Diagnostics">
            {diagnostics.map((d, i) => (
              <li key={`${d.code}-${i}`} className={cx('rounded-ctl px-3 py-2 text-[13.5px] leading-snug', d.level === 'error' ? 'bg-bad-bg' : 'bg-warn-bg')}>
                <span className={cx('font-medium', d.level === 'error' ? 'text-bad' : 'text-warn')}>{d.message}</span>
                {d.hint && <span className="block text-ink">{d.hint}</span>}
              </li>
            ))}
          </ul>
        )}
        {deployResult && (
          <p className="mt-2.5 text-[13.5px] text-ok" role="status">
            {deployResult.uploaded ? 'Engine uploaded' : 'Engine already up to date'} · sha256 <span className="font-mono text-[13px]">{deployResult.sha256.slice(0, 12)}…</span>
          </p>
        )}
        {deployError && <p className="mt-2.5 text-[13.5px] text-bad" role="alert">Deploy failed: {deployError.message}{deployError.hint ? ` · ${deployError.hint}` : ''}</p>}

        <dl className="mt-1">
          <Row label="Backend API" tone={health ? (health.status === 'ok' ? 'ok' : 'warn') : healthError ? 'fail' : 'pending'} value={health ? (health.status === 'ok' ? `Online · v${health.version}` : 'Degraded') : healthError ? 'Unreachable' : 'Checking…'} />
          <Row
            label="Native engine"
            tone={qnxChecking ? 'pending' : qnx?.engine_deployed ? 'ok' : qnx?.authenticated ? 'warn' : 'skip'}
            value={qnxChecking ? 'Checking…' : qnx?.engine_deployed ? `Deployed · v${qnx.engine_version ?? '?'}` : qnx?.authenticated ? 'Not deployed' : 'Unavailable'}
          />
          {details.map(({ k, v }) => <Row key={k} label={k} value={v ?? '—'} tone={v == null ? 'skip' : 'ok'} />)}
        </dl>
      </div>

      <ConfirmDialog
        open={confirm}
        title="Deploy the native engine?"
        confirmLabel="Deploy"
        cancelLabel="Not now"
        tone="primary"
        busy={deploying}
        onConfirm={() => void deploy()}
        onClose={() => !deploying && setConfirm(false)}
      >
        The locally built <span className="font-mono text-[13px] text-ink">pulsebudget_engine</span> is uploaded to the QNX guest over SFTP. The upload is skipped if the remote checksum already matches.
      </ConfirmDialog>
    </Card>
  );
}
