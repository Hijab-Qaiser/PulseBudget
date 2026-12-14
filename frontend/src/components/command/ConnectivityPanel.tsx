import { useEffect, useState, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Check, ChevronDown, LoaderCircle, Minus, PackageCheck, RefreshCw, TriangleExclamationPoint, X } from 'lucide-react';
import { api, ApiError } from '../../api/client';
import type { DeployResult, QnxInfo } from '../../api/types';
import { useSystemStatus } from '../../context/SystemStatus';
import { useToast } from '../../context/Toast';
import { fmtDateTime, fmtNumber } from '../../lib/format';
import { cx } from '../../lib/cx';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Skeleton } from '../ui/States';

type State = 'ok' | 'fail' | 'pending' | 'skip' | 'warn';

function archLabel(machine: string | undefined, unameAll: string | null | undefined): string | null {
  const proc = unameAll?.trim().split(/\s+/).pop();
  if (!machine) return proc ?? null;
  return proc && proc !== machine ? `${proc} (${machine})` : machine;
}

const BEAD: Record<State, string> = {
  ok: 'bg-mint text-white shadow-[0_0_0_4px_rgb(41_187_167/0.15)]',
  fail: 'bg-rose text-white shadow-[0_0_0_4px_rgb(243_79_124/0.15)]',
  warn: 'bg-gold text-plum',
  pending: 'bg-sky text-white',
  skip: 'bg-white text-subtle ring-1 ring-plum/15',
};

function BeadIcon({ state }: { state: State }) {
  if (state === 'ok') return <Check className="size-3" strokeWidth={3.2} aria-hidden />;
  if (state === 'fail') return <X className="size-3" strokeWidth={3.2} aria-hidden />;
  if (state === 'pending') return <LoaderCircle className="size-3 animate-spin" aria-hidden />;
  return <Minus className="size-3" strokeWidth={3} aria-hidden />;
}

function Row({ label, value, tone }: { label: string; value: ReactNode; tone: State }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5 text-[13.5px]">
      <span className="text-muted">{label}</span>
      <span className={cx('inline-flex items-center gap-1.5 font-medium', tone === 'ok' ? 'text-mint-700' : tone === 'fail' ? 'text-rose-700' : tone === 'warn' ? 'text-gold-800' : tone === 'pending' ? 'text-sky-700' : 'text-subtle')}>
        <span className={cx('size-1.5 rounded-full', tone === 'ok' ? 'bg-mint' : tone === 'fail' ? 'bg-rose' : tone === 'warn' ? 'bg-gold' : tone === 'pending' ? 'bg-sky' : 'bg-plum/20')} aria-hidden />
        {value}
      </span>
    </div>
  );
}

/**
 * QNX connectivity, verified by the backend: every passed step is a boolean
 * the backend returned as true. Also hosts the environment actions (re-check,
 * deploy) so they live next to the state they change.
 */
export function ConnectivityPanel({ delay = 0, className }: { delay?: number; className?: string }) {
  const reduce = useReducedMotion();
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
  const headline = qnxChecking ? 'Checking…' : passed === 4 ? 'Verified link' : qnx && !configured ? 'Not configured' : failedStep ? `${failedStep.label} failed` : 'Not checked';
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
    { k: 'Architecture', v: shownInfo ? archLabel(shownInfo.uname.machine, qnx?.uname) : null },
    { k: 'Local engine build', v: health ? (health.local_engine_built ? 'ready' : 'not built') : null },
    { k: 'Last checked', v: qnx ? fmtDateTime(qnx.checked_at) : null },
  ];

  return (
    <Card surface="glass" delay={delay} className={cx('flex flex-col', className)} aria-label="System status">
      <p className="eyebrow">QNX LINK · VERIFIED BY THE BACKEND</p>
      <div className="mt-2 flex items-end justify-between gap-3">
        <h2 className={cx('text-[26px] leading-tight font-bold tracking-[-0.035em]', passed === 4 ? 'text-plum' : failedStep ? 'text-rose-700' : 'text-plum/70')}>{headline}</h2>
        {qnx?.round_trip_ms != null && <span className="numeral pb-1 text-[15px] text-muted">{fmtNumber(qnx.round_trip_ms, 0)}<span className="ml-0.5 font-mono text-[11px]">ms</span></span>}
      </div>

      {/* Chain of the four SSH checks */}
      <ol className="relative mt-5 grid grid-cols-4" aria-label="Connection checks">
        <span className="absolute top-[11px] right-[12.5%] left-[12.5%] h-[2px] rounded bg-plum/10" aria-hidden />
        <motion.span
          className="absolute top-[11px] left-[12.5%] h-[2px] origin-left rounded bg-gradient-to-r from-mint to-[#4fc9b8]"
          style={{ width: '75%' }}
          initial={reduce ? false : { scaleX: 0 }}
          animate={{ scaleX: Math.max(0, passed - 1) / 3 }}
          transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1], delay: 0.3 }}
          aria-hidden
        />
        {steps.map((s) => (
          <li key={s.label} className="relative flex flex-col items-center gap-2 text-center" title={`${s.label}: ${s.state === 'ok' ? 'passed' : s.state === 'fail' ? 'failed' : s.state === 'pending' ? 'checking' : 'not checked'}`}>
            <span className={cx('grid size-6 place-items-center rounded-full', BEAD[s.state])}><BeadIcon state={s.state} /></span>
            <span className={cx('text-[12px] font-medium', s.state === 'ok' ? 'text-plum' : s.state === 'fail' ? 'text-rose-700' : 'text-muted')}>{s.label}</span>
          </li>
        ))}
      </ol>
      <p className="sr-only">{passed} of 4 checks passed</p>

      <div className="mt-4 divide-y divide-plum/[0.07]">
        <Row label="Backend API" tone={health ? (health.status === 'ok' ? 'ok' : 'warn') : healthError ? 'fail' : 'pending'} value={health ? (health.status === 'ok' ? `Online · v${health.version}` : 'Degraded') : healthError ? 'Unreachable' : 'Checking…'} />
        <Row
          label="Native engine"
          tone={qnxChecking ? 'pending' : qnx?.engine_deployed ? 'ok' : qnx?.authenticated ? 'warn' : 'skip'}
          value={qnxChecking ? 'Checking…' : qnx?.engine_deployed ? `Deployed · v${qnx.engine_version ?? '?'}` : qnx?.authenticated ? 'Not deployed' : 'Unavailable'}
        />
      </div>

      {!qnx && qnxError && <p className="mt-3 rounded-xl bg-rose-50/90 px-3 py-2 text-[12.5px] text-rose-700" role="alert">Status check failed: {qnxError.message}</p>}
      {qnx && !configured && (
        <div className="mt-3 rounded-xl bg-gold-50/90 p-3 text-[12.5px] leading-relaxed text-plum ring-1 ring-gold/35">
          <p className="font-semibold text-gold-800">No QNX guest configured</p>
          <p className="mt-1 text-muted">
            Set <code className="font-mono text-plum">PB_QNX_HOST</code>, <code className="font-mono text-plum">PB_QNX_USER</code> and <code className="font-mono text-plum">PB_SSH_KEY_PATH</code> in <code className="font-mono text-plum">backend/.env</code>.
          </p>
        </div>
      )}
      {diagnostics.length > 0 && (
        <ul className="scroll-thin mt-3 max-h-36 space-y-1.5 overflow-y-auto" aria-label="Diagnostics">
          {diagnostics.map((d, i) => (
            <li key={`${d.code}-${i}`} className={cx('rounded-xl px-3 py-2 text-[12.5px] leading-snug', d.level === 'error' ? 'bg-rose-50/90' : 'bg-gold-50/90')}>
              <span className="flex items-start gap-1.5">
                <TriangleExclamationPoint className={cx('mt-0.5 size-3.5 shrink-0', d.level === 'error' ? 'text-rose-700' : 'text-gold-800')} aria-hidden />
                <span><span className="font-medium text-plum">{d.message}</span>{d.hint && <span className="block text-muted">{d.hint}</span>}</span>
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-5 flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" icon={RefreshCw} loading={qnxChecking} disabled={!health} onClick={() => { void refreshHealth(); void checkQnx(); }}>Re-check</Button>
        <Button
          size="sm"
          variant="secondary"
          icon={PackageCheck}
          loading={deploying}
          disabled={!connected || busyElsewhere}
          title={!connected ? 'Requires a verified QNX connection' : busyElsewhere ? 'Unavailable while an experiment runs' : 'Uploads only if the checksum differs'}
          onClick={() => setConfirm(true)}
        >
          Deploy engine
        </Button>
      </div>
      {deployResult && (
        <p className="mt-3 text-[12.5px] text-mint-700" role="status">
          {deployResult.uploaded ? 'Engine uploaded' : 'Engine already up to date'} · sha256 <span className="font-mono">{deployResult.sha256.slice(0, 12)}…</span>
        </p>
      )}
      {deployError && <p className="mt-3 text-[12.5px] text-rose-700" role="alert">Deploy failed: {deployError.message}{deployError.hint ? ` · ${deployError.hint}` : ''}</p>}

      <details className="group mt-auto pt-4 [&_summary::-webkit-details-marker]:hidden">
        <summary className="flex cursor-pointer items-center justify-between border-t border-plum/[0.07] pt-3 text-[13px] font-medium text-muted hover:text-plum">
          Technical details
          <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <dl className="mt-2 space-y-1.5">
          {details.map(({ k, v }) => (
            <div key={k} className="flex items-center justify-between gap-3 text-[12.5px]">
              <dt className="text-muted">{k}</dt>
              <dd className="truncate font-mono text-plum">{v ?? '—'}</dd>
            </div>
          ))}
        </dl>
      </details>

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
        The locally built <span className="font-mono text-plum">pulsebudget_engine</span> is uploaded to the QNX guest over SFTP. The upload is skipped if the remote checksum already matches.
      </ConfirmDialog>
    </Card>
  );
}
