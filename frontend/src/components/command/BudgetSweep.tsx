import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../../api/client';
import type { ExperimentRecord } from '../../api/types';
import { DEFAULT_CONFIG } from '../../lib/experimentConfig';
import { judge, SWEEP_NAME, SWEEP_RATES, SWEEP_TAG, type Verdict } from '../../lib/budget';
import { fmtPct, fmtRate, fmtUs } from '../../lib/format';
import { arriveRows } from '../../motion/presence';
import { cx } from '../../lib/cx';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Overlay';

interface Step {
  rate: number;
  record: ExperimentRecord | null;
  verdict: Verdict | null;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const active = (r: ExperimentRecord) => r.status === 'queued' || r.status === 'running';

/**
 * Finds the pulse budget: runs real experiments at rising rates on the QNX
 * guest and stops at the first rate that misses. Every step is an ordinary
 * stored run, so it can be opened, analysed and compared like any other.
 */
export function BudgetSweep({ open, onClose, onChanged, canRun, blockedReason }: {
  open: boolean;
  onClose: () => void;
  /** Called whenever a run finishes, so the page behind can reload. */
  onChanged: () => void;
  canRun: boolean;
  blockedReason?: string;
}) {
  const navigate = useNavigate();
  const [steps, setSteps] = useState<Step[]>([]);
  const [running, setRunning] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const live = useRef(false);
  const body = useRef<HTMLTableSectionElement>(null);

  useEffect(() => () => { live.current = false; }, []);
  useEffect(() => { arriveRows(body.current, 'tr:last-child'); }, [steps.length]);

  const run = async () => {
    const tag = `${SWEEP_TAG}${Date.now().toString(36)}`;
    live.current = true;
    setRunning(true); setDone(false); setError(null); setSteps([]);
    try {
      for (const rate of SWEEP_RATES) {
        if (!live.current) return;
        setSteps((s) => [...s, { rate, record: null, verdict: null }]);
        let rec: ExperimentRecord | null = null;
        // One experiment runs at a time on the guest: if someone else's is active, wait for it.
        for (let tries = 0; !rec && tries < 60 && live.current; tries++) {
          try {
            rec = await api.createExperiment({
              name: `${SWEEP_NAME} · ${fmtRate(rate)}`,
              description: tag,
              execution_mode: 'qnx',
              config: { ...DEFAULT_CONFIG, rate },
            });
          } catch (e) {
            if (e instanceof ApiError && e.status === 409) { setWaiting(true); await wait(2000); } else throw e;
          }
        }
        setWaiting(false);
        if (!rec) throw new Error('The guest stayed busy with another experiment.');
        while (active(rec) && live.current) { await wait(700); rec = await api.getExperiment(rec.id); }
        if (!live.current) return;
        const verdict = judge(rec);
        const finished = rec;
        setSteps((s) => s.map((x) => (x.rate === rate ? { rate, record: finished, verdict } : x)));
        onChanged();
        if (!verdict.pass) break;
      }
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRunning(false); setWaiting(false); live.current = false;
    }
  };

  const judged = steps.filter((s) => s.verdict);
  const passed = judged.filter((s) => s.verdict?.pass);
  const failed = judged.find((s) => !s.verdict?.pass);
  const budget = passed.length ? passed[passed.length - 1] : null;
  const th = 'border-b border-line py-2 text-[13px] font-medium text-strong';
  const td = 'border-b border-line py-2.5 text-[13.5px]';

  return (
    <Dialog open={open} onClose={onClose} title="Find the pulse budget" className="max-w-[640px]"
      subtitle="Real runs at rising rates on the QNX guest, two seconds each, until one misses.">
      {done && (
        <div className="mb-4 rounded-ctl bg-neutral-bg px-4 py-3.5">
          <p className="text-[13px] text-muted">Pulse budget</p>
          <p className="mt-0.5 text-[28px] leading-9 font-semibold tracking-[-0.02em] text-strong">{budget ? fmtRate(budget.rate) : 'Below 1,000 p/s'}</p>
          <p className="mt-1 text-[13.5px] leading-relaxed text-ink">
            {budget
              ? <>The highest rate at which every pulse arrived and P99 stayed inside the {fmtUs(DEFAULT_CONFIG.deadline_us)} deadline. </>
              : <>Even the lowest rate did not meet the {fmtUs(DEFAULT_CONFIG.deadline_us)} deadline. </>}
            {failed ? <>At {fmtRate(failed.rate)} it failed: {failed.verdict?.reason}.</> : <>Every rate up to {fmtRate(SWEEP_RATES[SWEEP_RATES.length - 1])} passed, so the true limit is above this sweep.</>}
          </p>
        </div>
      )}

      {steps.length > 0 && (
        <table className="w-full border-separate border-spacing-0 text-left">
          <caption className="sr-only">Sweep steps</caption>
          <thead>
            <tr><th className={th}>Rate</th><th className={cx(th, 'text-right')}>P99</th><th className={cx(th, 'text-right')}>Delivered</th><th className={cx(th, 'pl-6')}>Result</th></tr>
          </thead>
          <tbody ref={body} className="tabular">
            {steps.map((s) => (
              <tr key={s.rate}>
                <td className={cx(td, 'font-medium text-strong')}>{fmtRate(s.rate)}</td>
                <td className={cx(td, 'text-right text-ink')}>{fmtUs(s.record?.summary?.latency_p99_us)}</td>
                <td className={cx(td, 'text-right text-ink')}>{fmtPct(s.record?.summary?.delivery_ratio, 2)}</td>
                <td className={cx(td, 'pl-6', !s.verdict ? 'text-muted' : s.verdict.pass ? 'text-ink' : 'text-warn')}>
                  {!s.verdict ? (waiting ? 'Waiting for another run to finish' : 'Measuring…') : s.verdict.pass ? 'Within deadline' : s.verdict.reason}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {steps.length === 0 && !error && (
        <p className="text-[13.5px] leading-relaxed text-ink">
          The sweep starts at {fmtRate(SWEEP_RATES[0])} and climbs to {fmtRate(SWEEP_RATES[SWEEP_RATES.length - 1])}. A rate passes when every pulse is delivered,
          none are rejected, and P99 latency stays inside the {fmtUs(DEFAULT_CONFIG.deadline_us)} deadline. It takes up to half a minute, and every step is saved as a normal run.
        </p>
      )}
      {error && <p className="mt-3 rounded-ctl bg-bad-bg px-3.5 py-2.5 text-[13.5px] text-bad" role="alert">Sweep stopped: {error}</p>}
      {!canRun && blockedReason && <p className="mt-3 text-[13.5px] text-warn">{blockedReason}</p>}

      <div className="mt-5 flex items-center justify-end gap-2">
        {done && budget?.record && <Button variant="ghost" onClick={() => navigate(`/analytics?id=${budget.record!.id}`)}>Analyse the passing run</Button>}
        <Button variant="primary" loading={running} disabled={!canRun || running} onClick={() => void run()}>
          {running ? 'Measuring' : done || error ? 'Run the sweep again' : 'Start the sweep'}
        </Button>
      </div>
    </Dialog>
  );
}
