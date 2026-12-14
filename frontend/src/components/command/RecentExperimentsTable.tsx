import { Link } from 'react-router-dom';
import type { ExperimentRecord } from '../../api/types';
import { fmtRate, fmtUs, PATTERN_LABEL } from '../../lib/format';
import { isPartialRecord } from '../../lib/experiments';
import { cx } from '../../lib/cx';
import { Card, CardHeader } from '../ui/Card';
import { DataSourceBadge, StatusBadge } from '../ui/Badges';
import { EmptyState, ErrorState, SkeletonRows } from '../ui/States';
import { Button } from '../ui/Button';

const dateFmt = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? '—'
    : `${d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })} ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
};

const TH = 'sticky top-0 z-10 border-b border-line bg-card px-2.5 py-2 text-[13px] font-medium text-strong';

/** The newest experiments. The table scrolls inside its panel; its header stays, with its divider. */
export function RecentExperimentsTable({ id, items, total, loading, error, onRetry, className }: {
  id?: string;
  items: ExperimentRecord[];
  total: number;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  className?: string;
}) {
  return (
    <Card id={id} flush className={cx('flex min-h-0 flex-col', className)} aria-label="Recent experiments">
      <CardHeader
        className="mb-0 px-5 pt-4 pb-3"
        title="Recent experiments"
        subtitle={loading ? undefined : `${items.length} of ${total}`}
        action={<Link to="/vault" className="text-[13.5px] font-medium text-muted transition-colors hover:text-strong">Open Vault</Link>}
      />
      {loading ? (
        <SkeletonRows rows={4} className="px-5 pb-5" />
      ) : error && items.length === 0 ? (
        <ErrorState className="mx-5 mb-5" error={error} title="Could not load experiments" action={<Button size="sm" onClick={onRetry}>Retry</Button>} />
      ) : items.length === 0 ? (
        <EmptyState title="No experiments yet" className="flex-1">
          Run one in the Experiment Lab.
        </EmptyState>
      ) : (
        <div className="scroll-thin min-h-0 flex-1 overflow-auto">
          <table className="w-full min-w-[640px] border-separate border-spacing-0 text-left text-[13.5px]">
            <caption className="sr-only">Most recent experiments</caption>
            <thead>
              <tr>
                <th scope="col" className={cx(TH, 'pl-5')}>Experiment</th>
                <th scope="col" className={TH}>Status</th>
                <th scope="col" className={TH}>Pattern</th>
                <th scope="col" className={cx(TH, 'text-right')}>Rate</th>
                <th scope="col" className={cx(TH, 'text-right')}>P50</th>
                <th scope="col" className={cx(TH, 'text-right')}>P99</th>
                <th scope="col" className={TH}>Source</th>
                <th scope="col" className={cx(TH, 'pr-5 text-right')}>Created</th>
              </tr>
            </thead>
            <tbody>
              {items.map((r) => {
                const partial = r.has_result && isPartialRecord(r);
                const td = 'border-b border-line px-2.5 py-3 whitespace-nowrap group-last:border-b-0';
                return (
                  <tr key={r.id} data-row className="group relative transition-colors hover:bg-hover">
                    <td className={cx(td, 'max-w-[200px] pl-5')}>
                      <Link
                        to={`/lab?run=${r.id}`}
                        className="block truncate font-medium text-strong after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:rounded-[4px] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent"
                        aria-label={`View experiment ${r.name}`}
                      >
                        {r.name}
                      </Link>
                    </td>
                    <td className={td}>
                      <StatusBadge status={r.status} />
                      {partial && r.status !== 'safety_stopped' && <span className="ml-2 text-[13px] text-warn">partial</span>}
                    </td>
                    <td className={cx(td, 'text-muted')}>{PATTERN_LABEL[r.config.pattern]}</td>
                    <td className={cx(td, 'tabular text-right text-ink')} title={r.config.pattern === 'ramp' ? `Ramps from ${fmtRate(r.config.ramp_start_rate)} to ${fmtRate(r.config.rate)}` : undefined}>
                      {fmtRate(r.config.rate)}
                    </td>
                    <td className={cx(td, 'tabular text-right text-ink')}>{fmtUs(r.summary?.latency_p50_us)}</td>
                    <td className={cx(td, 'tabular text-right text-ink')}>{fmtUs(r.summary?.latency_p99_us)}</td>
                    <td className={td}><DataSourceBadge source={r.data_source} compact /></td>
                    <td className={cx(td, 'tabular pr-5 text-right text-muted')}>{dateFmt(r.created_at)}</td>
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
