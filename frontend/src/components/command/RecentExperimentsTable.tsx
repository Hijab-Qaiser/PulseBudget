import { Link } from 'react-router-dom';
import { ArrowUpRight, ListChecks } from 'lucide-react';
import type { ExperimentRecord } from '../../api/types';
import { fmtRate, fmtUs, PATTERN_LABEL, shortId } from '../../lib/format';
import { isPartialRecord } from '../../lib/experiments';
import { Card, CardHeader } from '../ui/Card';
import { DataSourceBadge, StatusBadge } from '../ui/Badges';
import { EmptyState, ErrorState, SkeletonRows } from '../ui/States';
import { Button } from '../ui/Button';

const dateFmt = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ['—', '']
    : [d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }), d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })];
};

export function RecentExperimentsTable({ id, items, total, loading, error, onRetry, delay = 0 }: {
  id?: string;
  items: ExperimentRecord[];
  total: number;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  delay?: number;
}) {
  return (
    <Card id={id} delay={delay} className="scroll-mt-6" aria-label="Recent experiments">
      <CardHeader
        title="Recent experiments"
        subtitle={loading ? 'Loading…' : `${items.length} of ${total} saved · newest first`}
        icon={ListChecks}
        tone="lavender"
        action={<Link to="/vault" className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-[13px] font-medium text-rose-700 transition-colors hover:bg-rose-50">Open Vault <ArrowUpRight className="size-3.5" aria-hidden /></Link>}
      />
      {loading ? (
        <SkeletonRows rows={4} />
      ) : error && items.length === 0 ? (
        <ErrorState error={error} title="Could not load experiments" action={<Button size="sm" onClick={onRetry}>Retry</Button>} />
      ) : items.length === 0 ? (
        <EmptyState icon={ListChecks} title="No experiments yet">
          Experiments you run in the Experiment Lab appear here with their status and key measurements.
        </EmptyState>
      ) : (
        <div className="scroll-thin relative -mx-4 overflow-x-auto sm:-mx-6">
          <table className="w-full min-w-[620px] text-left text-[13px]">
            <caption className="sr-only">Most recent experiments</caption>
            <thead>
              <tr className="border-y border-line-soft bg-cream/40 text-[11.5px] font-medium tracking-[0.04em] text-subtle uppercase">
                <th scope="col" className="py-2.5 pr-3 pl-4 font-medium sm:pl-6">Experiment</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Status</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">Load</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">P50 · P99</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Source</th>
                <th scope="col" className="py-2.5 pr-4 pl-3 font-medium sm:pr-6">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {items.map((r) => {
                const [day, time] = dateFmt(r.created_at);
                const partial = isPartialRecord(r);
                return (
                  <tr key={r.id} className="group relative transition-colors hover:bg-cream/50">
                    <td className="py-3 pr-3 pl-4 sm:pl-6">
                      <Link
                        to={`/lab?run=${r.id}`}
                        className="font-medium text-plum after:absolute after:inset-0 hover:text-rose-700 focus-visible:outline-none"
                        aria-label={`View experiment ${r.name}`}
                      >
                        {r.name}
                      </Link>
                      <p className="mt-0.5 font-mono text-[11.5px] text-subtle">{shortId(r.id)}</p>
                    </td>
                    <td className="px-3 py-3"><StatusBadge status={r.status} /></td>
                    <td className="tabular px-3 py-3 text-right whitespace-nowrap">
                      <p className="font-mono text-plum">{r.config.pattern === 'ramp' ? `${fmtRate(r.config.ramp_start_rate)}→${fmtRate(r.config.rate)}` : fmtRate(r.config.rate)}</p>
                      <p className="mt-0.5 text-[11.5px] text-muted">{PATTERN_LABEL[r.config.pattern]}</p>
                    </td>
                    <td className="tabular px-3 py-3 text-right whitespace-nowrap">
                      <p className="font-mono text-plum">{fmtUs(r.summary?.latency_p50_us)} <span className="text-subtle">·</span> {fmtUs(r.summary?.latency_p99_us)}</p>
                      <p className="mt-0.5 text-[11.5px] text-muted">{!r.has_result ? 'no result' : partial ? <span className="text-gold-800">partial result</span> : 'full run'}</p>
                    </td>
                    <td className="px-3 py-3"><DataSourceBadge source={r.data_source} compact /></td>
                    <td className="py-3 pr-4 pl-3 whitespace-nowrap sm:pr-6">
                      <p className="text-plum">{day}</p>
                      <p className="mt-0.5 font-mono text-[11.5px] text-muted">{time}</p>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
