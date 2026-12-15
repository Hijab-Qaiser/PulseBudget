import { useLayoutEffect, useMemo, useRef, useState, useEffect } from 'react';
import { flushSync } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { GitCompareArrows, Plus, Search, X } from 'lucide-react';
import { api, ApiError } from '../api/client';
import { MAX_COMPARE, type DataSource, type ExperimentRecord, type ExperimentStatus, type Pattern } from '../api/types';
import { endToEndRatio, isPartialRecord, METRIC_HELP, SOURCE_LABEL, STATUS_LABEL } from '../lib/experiments';
import { fmtDateTime, fmtInt, fmtPct, fmtRate, fmtUs, PATTERN_LABEL, shortId } from '../lib/format';
import { cx } from '../lib/cx';
import { flipBy, leave, MK, mkTo } from '../motion/kit';
import { arriveRows, still, usePresence } from '../motion/presence';
import { useToast } from '../context/Toast';
import { Divider, Page, PageHeader } from '../components/layout/Page';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { DataSourceBadge, PartialBadge, StatusBadge } from '../components/ui/Badges';
import { Segmented } from '../components/ui/Controls';
import { EmptyState, ErrorState, SkeletonRows } from '../components/ui/States';
import { DateField } from '../components/ui/DateField';
import { Listbox } from '../components/ui/Listbox';
import { MetricTile, StatStrip } from '../components/ui/MetricTile';
import { Portal } from '../components/ui/Portal';
import { AnimatedFigure } from '../components/motion/AnimatedNumber';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { ExperimentDrawer } from '../components/vault/ExperimentDrawer';

const LIST_LIMIT = 500;

type StatusFilter = 'all' | ExperimentStatus;
type SortKey = 'newest' | 'oldest' | 'name' | 'p99' | 'rate';
interface Filters { q: string; status: StatusFilter; pattern: 'all' | Pattern; source: 'all' | DataSource; from: string; to: string }
const NO_FILTERS: Filters = { q: '', status: 'all', pattern: 'all', source: 'all', from: '', to: '' };

const localDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function Vault() {
  const navigate = useNavigate();
  const toast = useToast();
  // --- data -----------------------------------------------------------------------
  const [token, setToken] = useState(0);
  const [list, setList] = useState<{ token: number; items: ExperimentRecord[]; total: number; error: ApiError | null } | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    api.listExperiments({ limit: LIST_LIMIT }, ctrl.signal).then(
      (res) => setList({ token, items: res.items, total: res.total, error: null }),
      (e: unknown) => {
        if ((e as Error)?.name !== 'AbortError') setList((prev) => ({ token, items: prev?.items ?? [], total: prev?.total ?? 0, error: e instanceof ApiError ? e : new ApiError(0, 'unknown', String(e)) }));
      },
    );
    return () => ctrl.abort();
  }, [token]);
  const loading = !list;
  const items = useMemo(() => list?.items ?? [], [list]);
  const refresh = () => setToken((n) => n + 1);

  // --- filters ----------------------------------------------------------------------
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [sort, setSort] = useState<SortKey>('newest');
  // Cards read better than a horizontally scrolling table on phones.
  const [view, setView] = useState<'table' | 'cards'>(() => (typeof window !== 'undefined' && window.innerWidth < 640 ? 'cards' : 'table'));
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Flip: a filter or sort change moves the list instead of swapping it. Rows
  // (and filter words) that stay glide to their new place; new ones arrive after.
  const listRef = useRef<HTMLDivElement>(null);
  const change = (apply: () => void) => {
    const root = listRef.current;
    if (!root || still()) { apply(); return; }
    flipBy(root, '[data-flip]', (e) => e.dataset.flip, () => flushSync(apply));
  };
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => change(() => setFilters((f) => ({ ...f, [k]: v })));
  const clearFilters = () => change(() => setFilters(NO_FILTERS));

  const shown = useMemo(() => {
    const q = filters.q.trim().toLowerCase();
    const out = items.filter((r) =>
      (!q || r.name.toLowerCase().includes(q) || r.id.includes(q)) &&
      (filters.status === 'all' || r.status === filters.status) &&
      (filters.pattern === 'all' || r.config.pattern === filters.pattern) &&
      (filters.source === 'all' || r.data_source === filters.source) &&
      (!filters.from || localDate(r.created_at) >= filters.from) &&
      (!filters.to || localDate(r.created_at) <= filters.to));
    const p99 = (r: ExperimentRecord) => r.summary?.latency_p99_us ?? Number.POSITIVE_INFINITY;
    const cmp: Record<SortKey, (a: ExperimentRecord, b: ExperimentRecord) => number> = {
      newest: (a, b) => b.created_at.localeCompare(a.created_at),
      oldest: (a, b) => a.created_at.localeCompare(b.created_at),
      name: (a, b) => a.name.localeCompare(b.name),
      p99: (a, b) => p99(a) - p99(b),
      rate: (a, b) => b.config.rate - a.config.rate,
    };
    return [...out].sort(cmp[sort]);
  }, [items, filters, sort]);

  const chips: { key: keyof Filters; label: string }[] = [];
  if (filters.q) chips.push({ key: 'q', label: `“${filters.q}”` });
  if (filters.status !== 'all') chips.push({ key: 'status', label: STATUS_LABEL[filters.status] });
  if (filters.pattern !== 'all') chips.push({ key: 'pattern', label: PATTERN_LABEL[filters.pattern] });
  if (filters.source !== 'all') chips.push({ key: 'source', label: SOURCE_LABEL[filters.source] });
  if (filters.from) chips.push({ key: 'from', label: `from ${filters.from}` });
  if (filters.to) chips.push({ key: 'to', label: `to ${filters.to}` });

  const counts = useMemo(() => ({
    completed: items.filter((r) => r.status === 'completed').length,
    safety_stopped: items.filter((r) => r.status === 'safety_stopped').length,
    cancelled: items.filter((r) => r.status === 'cancelled').length,
    failed: items.filter((r) => r.status === 'failed').length,
  }), [items]);
  const scope = list && list.total > items.length ? `most recent ${items.length} of ${list.total}` : `all ${items.length} in this backend`;

  // --- selection & compare ---------------------------------------------------------------
  const [selected, setSelected] = useState<string[]>([]);
  const byId = useMemo(() => new Map(items.map((r) => [r.id, r])), [items]);
  // The bar keeps the last selection on screen while it leaves.
  const [barIds, setBarIds] = useState<string[]>([]);
  if (selected.length > 0 && barIds !== selected) setBarIds(selected);
  const selRecords = (selected.length > 0 ? selected : barIds).map((id) => byId.get(id)).filter((r): r is ExperimentRecord => !!r);
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const mixedSources = new Set(selRecords.map((r) => r.data_source)).size > 1;
  const compareBlock =
    selRecords.length < 2 ? 'Select at least two runs to compare'
      : selRecords.length > MAX_COMPARE ? `At most ${MAX_COMPARE} runs (one baseline + ${MAX_COMPARE - 1})`
      : selRecords.some((r) => !r.has_result) ? 'Every selected run needs engine results'
      : mixedSources ? 'Real QNX and synthetic runs cannot be compared'
      : null;
  const compare = () => {
    if (compareBlock || selected.length === 0) return;
    const [base, ...rest] = selRecords;
    navigate(`/analytics?id=${base.id}&compare=${rest.map((r) => r.id).join(',')}#compare`);
  };

  // --- drawer & delete ----------------------------------------------------------------------
  const [openId, setOpenId] = useState<string | null>(null);
  const openRecord = openId ? byId.get(openId) ?? null : null;
  const [pendingDelete, setPendingDelete] = useState<ExperimentRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<ApiError | null>(null);
  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.deleteExperiment(pendingDelete.id);
      toast({ tone: 'success', title: 'Experiment deleted', body: `“${pendingDelete.name}” and its stored results were removed.` });
      setSelected((s) => s.filter((x) => x !== pendingDelete.id));
      setOpenId((o) => (o === pendingDelete.id ? null : o));
      setPendingDelete(null);
      refresh();
    } catch (e) {
      setDeleteError(e instanceof ApiError ? e : new ApiError(0, 'unknown', String(e)));
    } finally {
      setDeleting(false);
    }
  };

  const { mounted: barMounted, ref: barRef } = usePresence<HTMLDivElement>(
    selected.length > 0,
    (el) => { mkTo(el, { opacity: '1', transform: 'none' }, { duration: MK.piece, easing: MK.out, fill: 'both' }, el.getAnimations().length ? undefined : { opacity: '0', transform: 'translateY(12px)' }); },
    (el) => leave([el]),
  );

  // Rows that join after the page arrived (data loaded, or the other view) settle in one after another.
  const hasRows = !loading && shown.length > 0;
  useLayoutEffect(() => { if (hasRows) arriveRows(listRef.current); }, [hasRows, view]);

  return (
    <>
      <Page fit>
        <PageHeader title="Vault">
          <Link to="/lab" tabIndex={-1}><Button variant="primary" icon={Plus}>New experiment</Button></Link>
        </PageHeader>

        {/* Search, filters and sort: one row of controls that share a height. */}
        <div data-hold className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <label className="relative block w-full sm:w-56 sm:flex-1">
            <span className="sr-only">Search experiments</span>
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-quiet" strokeWidth={1.75} aria-hidden />
            <input
              type="search"
              value={filters.q}
              onChange={(e) => set('q', e.target.value)}
              placeholder="Search name or id"
              className={cx(FIELD, 'w-full pr-3 pl-8')}
            />
          </label>
          {/* Filters: always on the row from sm up; a collapsible group on phones */}
          <button
            type="button"
            onClick={() => setFiltersOpen((v) => !v)}
            aria-expanded={filtersOpen}
            aria-controls="vault-filters"
            className="flex h-[33px] items-center gap-1.5 rounded-ctl text-[14px] font-medium text-ink transition-colors hover:text-strong sm:hidden"
          >
            Filters &amp; sort{chips.length > 0 && <span className="tabular text-muted">{chips.length}</span>}
            <span className="text-quiet">· {filtersOpen ? 'Hide' : 'Show'}</span>
          </button>
          <div id="vault-filters" className={cx('w-full grid-cols-2 items-center gap-x-3 gap-y-2 sm:flex sm:w-auto sm:flex-wrap', filtersOpen ? 'grid' : 'hidden')}>
            <Listbox<StatusFilter> label="Status" hideLabel value={filters.status} active={filters.status !== 'all'} onChange={(v) => set('status', v)} className="sm:w-[136px]"
              options={[{ value: 'all', label: 'All statuses' }, { value: 'completed', label: 'Completed' }, { value: 'safety_stopped', label: 'Safety stop' }, { value: 'cancelled', label: 'Cancelled' }, { value: 'failed', label: 'Failed' }, { value: 'running', label: 'Running' }, { value: 'queued', label: 'Queued' }]} />
            <Listbox<Filters['pattern']> label="Pattern" hideLabel value={filters.pattern} active={filters.pattern !== 'all'} onChange={(v) => set('pattern', v)} className="sm:w-[136px]"
              options={[{ value: 'all', label: 'All patterns' }, { value: 'constant', label: 'Constant' }, { value: 'burst', label: 'Burst' }, { value: 'ramp', label: 'Ramp' }]} />
            <Listbox<Filters['source']> label="Source" hideLabel value={filters.source} active={filters.source !== 'all'} onChange={(v) => set('source', v)} className="sm:w-[136px]"
              options={[{ value: 'all', label: 'All sources' }, { value: 'qnx_native_engine', label: 'Real QNX' }, { value: 'synthetic', label: 'Synthetic preview' }]} />
            <DateField label="From" className="sm:w-[150px]" value={filters.from} max={filters.to || undefined} onChange={(v) => set('from', v)} />
            <DateField label="To" className="sm:w-[150px]" value={filters.to} min={filters.from || undefined} onChange={(v) => set('to', v)} />
            <Listbox<SortKey> label="Sort" hideLabel value={sort} onChange={(v) => change(() => setSort(v))} className="sm:w-[136px]"
              options={[{ value: 'newest', label: 'Newest first' }, { value: 'oldest', label: 'Oldest first' }, { value: 'name', label: 'Name A–Z' }, { value: 'p99', label: 'Lowest P99' }, { value: 'rate', label: 'Highest rate' }]} />
          </div>
        </div>

        <StatStrip aria-label="Overview" className="shrink-0 grid-cols-2 sm:grid-cols-5">
          <MetricTile className="col-span-2 sm:col-span-1" label="Experiments" loading={loading} figure={{ value: items.length, kind: 'int' }} sub={loading ? 'Loading…' : scope} />
          <MetricTile label="Completed" loading={loading} figure={{ value: counts.completed, kind: 'int' }} sub="full measurements" />
          <MetricTile label="Safety stop" loading={loading} figure={{ value: counts.safety_stopped, kind: 'int' }} sub="ended early" />
          <MetricTile label="Cancelled" loading={loading} figure={{ value: counts.cancelled, kind: 'int' }} sub="partial results" />
          <MetricTile label="Failed" loading={loading} figure={{ value: counts.failed, kind: 'int' }} sub="see error details" />
        </StatStrip>

        <Card flush aria-label="Experiments" className="flex flex-col xl:min-h-0 xl:flex-1">
          <div ref={listRef} className="flex min-h-0 flex-1 flex-col">
            <div className="flex min-h-[45px] flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-4 py-1.5 text-[13.5px] text-muted">
              <span className="tabular" aria-live="polite">{loading ? 'Loading…' : `${shown.length} of ${items.length} shown`}</span>
              {chips.map((c) => (
                <span key={c.key} data-flip={`chip-${c.key}`} className="inline-flex items-center gap-0.5 font-medium text-strong">
                  {c.label}
                  <button
                    type="button"
                    onClick={() => set(c.key, NO_FILTERS[c.key] as never)}
                    className="grid size-[22px] place-items-center rounded-ctl text-quiet transition-colors hover:bg-hover hover:text-strong"
                    aria-label={`Remove filter ${c.label}`}
                  >
                    <X className="size-3.5" strokeWidth={1.75} aria-hidden />
                  </button>
                </span>
              ))}
              {chips.length > 0 && <button type="button" onClick={clearFilters} className="rounded-[4px] font-medium text-muted transition-colors hover:text-strong">Clear all</button>}
              <Segmented<'table' | 'cards'>
                label="View"
                size="sm"
                className="ml-auto"
                value={view}
                onChange={setView}
                options={[{ value: 'table', label: 'Table' }, { value: 'cards', label: 'Cards' }]}
              />
            </div>

            <div className="scroll-thin min-h-0 flex-1 overflow-x-auto xl:overflow-y-auto">
              {loading ? (
                <SkeletonRows rows={6} className="p-4" />
              ) : list?.error && items.length === 0 ? (
                <ErrorState className="m-4" error={list.error} title="Could not load experiments" action={<Button size="sm" onClick={refresh}>Retry</Button>} />
              ) : items.length === 0 ? (
                <EmptyState title="The vault is empty" action={<Link to="/lab"><Button>Run your first experiment</Button></Link>}>
                  Every experiment you run (real QNX or clearly labelled synthetic previews) is stored here with its configuration, measurements and reports.
                </EmptyState>
              ) : shown.length === 0 ? (
                <EmptyState title="No experiments match" action={<Button onClick={clearFilters}>Clear filters</Button>}>
                  Try a broader search or remove some filters.
                </EmptyState>
              ) : view === 'table' ? (
                <VaultTable rows={shown} selected={selected} onToggle={toggle} onOpen={setOpenId} onToggleAll={(ids) => setSelected(ids)} />
              ) : (
                <VaultCards rows={shown} selected={selected} onToggle={toggle} onOpen={setOpenId} />
              )}
            </div>
            {list?.error && items.length > 0 && <p className="border-t border-line px-4 py-2 text-[13px] text-bad">Refresh failed: {list.error.message}. Showing the last loaded list.</p>}
          </div>
        </Card>
      </Page>

      {/* Contextual action bar: floats over the page, arrives and leaves with the selection */}
      {barMounted && (
        <Portal>
          <div
            ref={barRef}
            role="region"
            aria-label="Selection actions"
            className="fixed inset-x-3 bottom-20 z-40 mx-auto flex max-w-2xl flex-wrap items-center gap-x-3 gap-y-1.5 rounded-menu border border-line bg-sheet py-2 pr-2 pl-4 shadow-pop sm:bottom-6"
          >
            <span className="text-[13.5px] font-medium text-strong"><AnimatedFigure value={selRecords.length} kind="int" /> selected</span>
            <Divider />
            <span className="min-w-0 flex-1 truncate text-[13.5px] text-muted">
              {compareBlock ?? `Baseline: ${selRecords[0]?.name}`}
            </span>
            <Button size="sm" variant="ghost" onClick={() => setSelected([])}>Clear</Button>
            <Button size="sm" variant="soft" icon={GitCompareArrows} onClick={compare} disabled={!!compareBlock} title={compareBlock ?? undefined}>Compare</Button>
          </div>
        </Portal>
      )}

      <ExperimentDrawer record={openRecord} onClose={() => { if (!pendingDelete) setOpenId(null); }} onDelete={(r) => { setDeleteError(null); setPendingDelete(r); }} />

      <ConfirmDialog
        open={!!pendingDelete}
        title="Delete this experiment?"
        confirmLabel="Delete experiment"
        cancelLabel="Keep it"
        busy={deleting}
        onConfirm={() => void confirmDelete()}
        onClose={() => !deleting && setPendingDelete(null)}
      >
        <span className="font-medium text-strong">“{pendingDelete?.name}”</span> and its stored results, samples and reports are removed from this backend. This cannot be undone.
        {deleteError && (
          <span role="alert" className="mt-2 block text-bad">
            {deleteError.code === 'experiment_active' ? 'This experiment is still active and cannot be deleted yet.' : deleteError.message}
          </span>
        )}
      </ConfirmDialog>
    </>
  );
}

/** A 33px field on the sheet, matching the listboxes beside it. */
const FIELD = 'h-[33px] rounded-ctl border bg-transparent text-[14px] text-strong transition-colors placeholder:text-quiet hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent';

function SelectBox({ checked, onChange, label, disabled }: { checked: boolean; onChange: () => void; label: string; disabled?: boolean }) {
  return (
    <input type="checkbox" checked={checked} disabled={disabled} onChange={onChange} aria-label={label} className="relative z-10 block" />
  );
}

/** Sticky header cell: it keeps its divider (drawn inside the cell) while rows scroll under it. */
const TH = 'sticky top-0 z-20 bg-card py-2.5 font-medium whitespace-nowrap shadow-[inset_0_-1px_0_var(--line)]';

function VaultTable({ rows, selected, onToggle, onToggleAll, onOpen }: {
  rows: ExperimentRecord[]; selected: string[]; onToggle: (id: string) => void; onToggleAll: (ids: string[]) => void; onOpen: (id: string) => void;
}) {
  const allSelected = rows.length > 0 && rows.every((r) => selected.includes(r.id));
  return (
    <table className="w-full min-w-[880px] text-[13.5px]">
      <caption className="sr-only">Stored experiments</caption>
      <thead>
        <tr className="text-left text-strong">
          <th scope="col" className={cx(TH, 'w-11 pr-2 pl-4')}>
            <SelectBox checked={allSelected} onChange={() => onToggleAll(allSelected ? [] : rows.map((r) => r.id))} label="Select all shown" />
          </th>
          <th scope="col" className={cx(TH, 'pr-4')}>Experiment</th>
          <th scope="col" className={cx(TH, 'pr-4')}>Status</th>
          <th scope="col" className={cx(TH, 'pr-4')}>Load</th>
          <th scope="col" className={cx(TH, 'pr-4 text-right')}>P50 · P99</th>
          <th scope="col" className={cx(TH, 'pr-4 text-right')} title={`${METRIC_HELP.delivered} ${METRIC_HELP.endToEnd}`}>Delivered · accepted</th>
          <th scope="col" className={cx(TH, 'pr-4')}>Source</th>
          <th scope="col" className={cx(TH, 'pr-4')}>Created</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const isSel = selected.includes(r.id);
          return (
            <tr key={r.id} data-row data-flip={r.id} className={cx('group relative border-b border-line align-top transition-colors last:border-0', isSel ? 'bg-sel' : 'hover:bg-hover')}>
              <td className="py-3 pr-2 pl-4"><SelectBox checked={isSel} onChange={() => onToggle(r.id)} label={`Select ${r.name}`} /></td>
              <td className="max-w-[320px] py-2.5 pr-4">
                <button type="button" onClick={() => onOpen(r.id)} className="block max-w-full text-left after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent">
                  <span className="block truncate font-medium text-strong">{r.name}</span>
                </button>
              </td>
              <td className="py-3 pr-4"><span className="flex flex-wrap items-center gap-x-2 gap-y-1"><StatusBadge status={r.status} />{isPartialRecord(r) && <PartialBadge />}</span></td>
              <td className="py-2.5 pr-4 whitespace-nowrap">
                <span className="tabular text-ink">{fmtRate(r.config.rate)}</span>
                <span className="block text-[13px] text-muted">{PATTERN_LABEL[r.config.pattern]} · {r.config.duration_ms >= 1000 ? `${r.config.duration_ms / 1000} s` : `${r.config.duration_ms} ms`}</span>
              </td>
              <td className="tabular py-2.5 pr-4 text-right whitespace-nowrap text-ink">
                {r.summary ? <>{fmtUs(r.summary.latency_p50_us)} · {fmtUs(r.summary.latency_p99_us)}</> : <span className="text-muted">no result</span>}
              </td>
              <td className="tabular py-2.5 pr-4 text-right text-ink">
                {r.summary ? fmtPct(r.summary.delivery_ratio, 2) : '—'}
                {/* Delivery is received / sent OK; end-to-end success and rejected sends must stay visible beside it. */}
                {r.summary && <span className="block text-[13px] whitespace-nowrap text-muted">{fmtPct(endToEndRatio(r.summary), 2)} end-to-end</span>}
                {!!r.summary?.send_failed && <span className="block text-[13px] whitespace-nowrap text-warn">{fmtInt(r.summary.send_failed)} send failed</span>}
              </td>
              <td className="py-3 pr-4"><DataSourceBadge source={r.data_source} compact /></td>
              <td className="tabular py-2.5 pr-4 whitespace-nowrap text-muted">{fmtDateTime(r.created_at)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** The same list as columns of entries split by hairlines (no boxes): reads better than a wide table on phones. */
function VaultCards({ rows, selected, onToggle, onOpen }: { rows: ExperimentRecord[]; selected: string[]; onToggle: (id: string) => void; onOpen: (id: string) => void }) {
  return (
    <ul className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
      {rows.map((r) => {
        const isSel = selected.includes(r.id);
        return (
          <li key={r.id} data-row data-flip={r.id} className={cx('relative flex flex-col border-b border-line px-4 py-3.5 transition-colors', isSel ? 'bg-sel' : 'hover:bg-hover')}>
            <div className="flex items-start justify-between gap-2">
              <button type="button" onClick={() => onOpen(r.id)} className="min-w-0 text-left after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent">
                <span className="block truncate text-[14px] font-medium text-strong">{r.name}</span>
                <span className="font-mono text-[13px] text-quiet">{shortId(r.id)}</span>
              </button>
              <SelectBox checked={isSel} onChange={() => onToggle(r.id)} label={`Select ${r.name}`} />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <StatusBadge status={r.status} />
              {isPartialRecord(r) && <PartialBadge />}
              <DataSourceBadge source={r.data_source} compact />
            </div>
            <dl className="mt-3 grid grid-cols-3 gap-2 text-[13px]">
              <div><dt className="text-muted">P99</dt><dd className="tabular mt-0.5 text-[13.5px] font-medium text-strong">{fmtUs(r.summary?.latency_p99_us)}</dd></div>
              <div><dt className="text-muted">Rate</dt><dd className="tabular mt-0.5 text-[13.5px] font-medium text-strong">{fmtRate(r.config.rate)}</dd></div>
              <div title={`${METRIC_HELP.delivered} ${METRIC_HELP.endToEnd}`}><dt className="text-muted">Delivered · accepted</dt><dd className="tabular mt-0.5 text-[13.5px] font-medium text-strong">{r.summary ? fmtPct(r.summary.delivery_ratio, 1) : '—'}{r.summary && <span className="block text-[13px] font-normal text-muted">{fmtPct(endToEndRatio(r.summary), 1)} end-to-end</span>}{!!r.summary?.send_failed && <span className="block text-[13px] font-normal text-warn">{fmtInt(r.summary.send_failed)} send failed</span>}</dd></div>
            </dl>
            <p className="mt-2.5 text-[13px] text-quiet">{PATTERN_LABEL[r.config.pattern]} · {fmtDateTime(r.created_at)}</p>
          </li>
        );
      })}
    </ul>
  );
}
