import { useMemo, useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Archive, ArrowDownUp, FlaskConical, GitCompareArrows, LayoutGrid, Plus, Rows3, Search, SearchX, SlidersHorizontal, X,
} from 'lucide-react';
import { api, ApiError } from '../api/client';
import { MAX_COMPARE, type DataSource, type ExperimentRecord, type ExperimentStatus, type Pattern } from '../api/types';
import { endToEndRatio, isPartialRecord, METRIC_HELP, SOURCE_LABEL, STATUS_LABEL } from '../lib/experiments';
import { fmtDateTime, fmtInt, fmtPct, fmtRate, fmtUs, PATTERN_LABEL, shortId } from '../lib/format';
import { DURATION, EASE_OUT, stagger } from '../lib/motion';
import { cx } from '../lib/cx';
import { useToast } from '../context/Toast';
import { TopBar } from '../components/layout/TopBar';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { DataSourceBadge, PartialBadge, StatusBadge } from '../components/ui/Badges';
import { Segmented } from '../components/ui/Controls';
import { EmptyState, ErrorState, SkeletonRows } from '../components/ui/States';
import { Listbox } from '../components/ui/Listbox';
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
  const reduce = useReducedMotion();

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
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setFilters((f) => ({ ...f, [k]: v }));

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
  const selRecords = selected.map((id) => byId.get(id)).filter((r): r is ExperimentRecord => !!r);
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const mixedSources = new Set(selRecords.map((r) => r.data_source)).size > 1;
  const compareBlock =
    selRecords.length < 2 ? 'Select at least two runs to compare'
      : selRecords.length > MAX_COMPARE ? `At most ${MAX_COMPARE} runs (one baseline + ${MAX_COMPARE - 1})`
      : selRecords.some((r) => !r.has_result) ? 'Every selected run needs engine results'
      : mixedSources ? 'Real QNX and synthetic runs cannot be compared'
      : null;
  const compare = () => {
    if (compareBlock) return;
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

  return (
    <>
      <TopBar
        eyebrow="04 — ARCHIVE"
        title="Experiment Vault"
        description="Every stored experiment: search, filter, inspect, compare and export."
        action={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <label className="relative min-w-0 flex-1 sm:w-64 sm:flex-none">
              <span className="sr-only">Search experiments</span>
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle" aria-hidden />
              <input
                type="search"
                value={filters.q}
                onChange={(e) => set('q', e.target.value)}
                placeholder="Search name or id"
                className="h-10 w-full rounded-full bg-white/75 pr-4 pl-9 text-[13.5px] text-plum shadow-[inset_0_1px_0_#fff,0_1px_2px_rgb(55_36_92/0.05)] ring-1 ring-plum/[0.09] backdrop-blur-md placeholder:text-subtle focus:ring-2 focus:ring-rose/35 focus:outline-none"
              />
            </label>
            <Link to="/lab" tabIndex={-1}><Button variant="primary" icon={Plus}>New experiment</Button></Link>
          </div>
        }
      />

      {/* Ledger overview ------------------------------------------------------- */}
      <Card as="section" surface="glass" flush delay={stagger(0)} aria-label="Overview" className="mb-4 overflow-hidden lg:mb-6">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
          <div className="relative flex items-end gap-4 border-plum/[0.07] px-6 py-5 sm:px-7 lg:border-r">
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-muted">Experiments</p>
              <p className="numeral mt-1 text-[48px] leading-none text-plum">{loading ? <span className="inline-block h-11 w-16 animate-pulse rounded-xl bg-plum/[0.06]" /> : <AnimatedFigure value={items.length} kind="int" />}</p>
              <p className="mt-1.5 text-[12px] text-subtle">{loading ? 'Loading…' : scope}</p>
            </div>
          </div>
          <div className="px-6 py-5 sm:px-7">
            <StatusProportion loading={loading} total={items.length} counts={counts} />
            <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
              <StatusReadout label="Completed" value={loading ? null : counts.completed} note="full measurements" color="#2fb8a3" />
              <StatusReadout label="Safety stop" value={loading ? null : counts.safety_stopped} note="ended early" color={SAFETY_STOP_COLOR} />
              <StatusReadout label="Cancelled" value={loading ? null : counts.cancelled} note="partial results" color="#e8a21a" />
              <StatusReadout label="Failed" value={loading ? null : counts.failed} note="see error details" color="#e2507a" />
            </div>
          </div>
        </div>
      </Card>

      <Card delay={stagger(1)} aria-label="Experiments" className="min-w-0">
        {/* Filter bar: always visible from sm up; a collapsible section on phones */}
        <button
          type="button"
          onClick={() => setFiltersOpen((v) => !v)}
          aria-expanded={filtersOpen}
          aria-controls="vault-filters"
          className="press flex h-10 w-full items-center justify-between rounded-full bg-white/75 px-4 text-[13.5px] font-medium text-plum ring-1 ring-plum/[0.09] sm:hidden"
        >
          <span className="flex items-center gap-2"><SlidersHorizontal className="size-4" aria-hidden />Filters &amp; sort{chips.length > 0 && <span className="rounded-full bg-rose-50 px-2 text-[12px] text-rose-700">{chips.length}</span>}</span>
          <span className="text-[12px] text-muted">{filtersOpen ? 'Hide' : 'Show'}</span>
        </button>
        <div id="vault-filters" className={cx('mt-3 grid-cols-2 items-end gap-3 sm:mt-0 sm:flex sm:flex-wrap', filtersOpen ? 'grid' : 'hidden')}>
          <Listbox<StatusFilter> label="Status" value={filters.status} active={filters.status !== 'all'} onChange={(v) => set('status', v)} className="sm:w-40"
            options={[{ value: 'all', label: 'All statuses' }, { value: 'completed', label: 'Completed' }, { value: 'safety_stopped', label: 'Safety stop' }, { value: 'cancelled', label: 'Cancelled' }, { value: 'failed', label: 'Failed' }, { value: 'running', label: 'Running' }, { value: 'queued', label: 'Queued' }]} />
          <Listbox<Filters['pattern']> label="Pattern" value={filters.pattern} active={filters.pattern !== 'all'} onChange={(v) => set('pattern', v)} className="sm:w-36"
            options={[{ value: 'all', label: 'All patterns' }, { value: 'constant', label: 'Constant' }, { value: 'burst', label: 'Burst' }, { value: 'ramp', label: 'Ramp' }]} />
          <Listbox<Filters['source']> label="Source" value={filters.source} active={filters.source !== 'all'} onChange={(v) => set('source', v)} className="sm:w-44"
            options={[{ value: 'all', label: 'All sources' }, { value: 'qnx_native_engine', label: 'Real QNX' }, { value: 'synthetic', label: 'Synthetic preview' }]} />
          <DateField label="From" value={filters.from} max={filters.to || undefined} onChange={(v) => set('from', v)} />
          <DateField label="To" value={filters.to} min={filters.from || undefined} onChange={(v) => set('to', v)} />
          <Listbox<SortKey> label="Sort" icon={<ArrowDownUp className="size-3.5" aria-hidden />} value={sort} onChange={setSort} className="sm:w-40"
            options={[{ value: 'newest', label: 'Newest first' }, { value: 'oldest', label: 'Oldest first' }, { value: 'name', label: 'Name A–Z' }, { value: 'p99', label: 'Lowest P99' }, { value: 'rate', label: 'Highest rate' }]} />
        </div>

        <div className="mt-4 flex min-h-7 flex-wrap items-center gap-2 text-[12.5px] text-muted">
          <span className="tabular" aria-live="polite">{loading ? 'Loading…' : `${shown.length} of ${items.length} shown`}</span>
          <AnimatePresence initial={false}>
            {chips.map((c) => (
              <motion.button
                key={c.key}
                type="button"
                layout={!reduce}
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                transition={{ duration: DURATION.fast }}
                onClick={() => set(c.key, NO_FILTERS[c.key] as never)}
                className="inline-flex h-7 items-center gap-1 rounded-full bg-rose-50 pr-2 pl-3 font-medium text-rose-700 ring-1 ring-rose/20 ring-inset transition-colors hover:bg-rose-100"
                aria-label={`Remove filter ${c.label}`}
              >
                {c.label} <X className="size-3.5" aria-hidden />
              </motion.button>
            ))}
          </AnimatePresence>
          {chips.length > 0 && <button type="button" onClick={() => setFilters(NO_FILTERS)} className="font-medium text-plum underline-offset-2 hover:underline">Clear all</button>}
          <div className="ml-auto">
            <Segmented<'table' | 'cards'>
              label="View"
              size="sm"
              value={view}
              onChange={setView}
              options={[
                { value: 'table', label: <><Rows3 className="size-3.5" aria-hidden /> Table</> },
                { value: 'cards', label: <><LayoutGrid className="size-3.5" aria-hidden /> Cards</> },
              ]}
            />
          </div>
        </div>

        <div className="mt-3">
          {loading ? (
            <SkeletonRows rows={6} />
          ) : list?.error && items.length === 0 ? (
            <ErrorState error={list.error} title="Could not load experiments" action={<Button size="sm" onClick={refresh}>Retry</Button>} />
          ) : items.length === 0 ? (
            <EmptyState icon={Archive} title="The vault is empty" action={<Link to="/lab"><Button variant="primary" icon={FlaskConical}>Run your first experiment</Button></Link>}>
              Every experiment you run (real QNX or clearly labelled synthetic previews) is stored here with its configuration, measurements and reports.
            </EmptyState>
          ) : shown.length === 0 ? (
            <EmptyState icon={SearchX} title="No experiments match" action={<Button onClick={() => setFilters(NO_FILTERS)}>Clear filters</Button>}>
              Try a broader search or remove some filters.
            </EmptyState>
          ) : (
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={view}
                initial={reduce ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduce ? undefined : { opacity: 0, y: -6 }}
                transition={{ duration: DURATION.page, ease: EASE_OUT }}
              >
                {view === 'table'
                  ? <VaultTable rows={shown} selected={selected} onToggle={toggle} onOpen={setOpenId} onToggleAll={(ids) => setSelected(ids)} />
                  : <VaultCards rows={shown} selected={selected} onToggle={toggle} onOpen={setOpenId} />}
              </motion.div>
            </AnimatePresence>
          )}
          {list?.error && items.length > 0 && <p className="mt-3 text-[12.5px] text-rose-700">Refresh failed: {list.error.message}. Showing the last loaded list.</p>}
        </div>
      </Card>

      {/* Contextual action bar ------------------------------------------------------ */}
      <Portal>
      <AnimatePresence>
        {selected.length > 0 && (
          <motion.div
            role="region"
            aria-label="Selection actions"
            initial={reduce ? false : { opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? undefined : { opacity: 0, y: 24 }}
            transition={{ duration: DURATION.card, ease: EASE_OUT }}
            className="glass fixed inset-x-3 bottom-24 z-40 mx-auto flex max-w-2xl flex-wrap items-center gap-3 rounded-full py-2.5 pr-2.5 pl-5 shadow-float sm:bottom-6"
          >
            <motion.span key={selected.length} initial={reduce ? false : { scale: 1.25 }} animate={{ scale: 1 }} className="numeral grid size-8 place-items-center rounded-full bg-brand-solid text-[13px] text-white" aria-hidden>{selected.length}</motion.span>
            <span className="tabular text-[13px] font-semibold text-plum">{selected.length} selected</span>
            <span className="min-w-0 flex-1 truncate text-[12.5px] text-muted">
              {compareBlock ?? `Baseline: ${selRecords[0]?.name}`}
            </span>
            <Button size="sm" variant="ghost" onClick={() => setSelected([])}>Clear</Button>
            <Button size="sm" variant="primary" icon={GitCompareArrows} onClick={compare} disabled={!!compareBlock} title={compareBlock ?? undefined}>Compare</Button>
          </motion.div>
        )}
      </AnimatePresence>
      </Portal>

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
        <span className="font-semibold text-plum">“{pendingDelete?.name}”</span> and its stored results, samples and reports are removed from this backend. This cannot be undone.
        {deleteError && (
          <span role="alert" className="mt-2 block text-rose-700">
            {deleteError.code === 'experiment_active' ? 'This experiment is still active and cannot be deleted yet.' : deleteError.message}
          </span>
        )}
      </ConfirmDialog>
    </>
  );
}

/** Between the cancelled (gold) and failed (rose) hues: partial like a cancel, but ended by the engine's safety mechanism. */
const SAFETY_STOP_COLOR = '#ea7a45';

function StatusProportion({ loading, total, counts }: { loading: boolean; total: number; counts: { completed: number; safety_stopped: number; cancelled: number; failed: number } }) {
  const reduce = useReducedMotion();
  const other = Math.max(0, total - counts.completed - counts.safety_stopped - counts.cancelled - counts.failed);
  const parts = [
    { key: 'completed', n: counts.completed, color: 'linear-gradient(90deg,#4fd6c2,#2fb8a3)' },
    { key: 'safety_stopped', n: counts.safety_stopped, color: 'linear-gradient(90deg,#f5a06f,#ea7a45)' },
    { key: 'cancelled', n: counts.cancelled, color: 'linear-gradient(90deg,#f6c25a,#e8a21a)' },
    { key: 'failed', n: counts.failed, color: 'linear-gradient(90deg,#f27d9c,#e2507a)' },
    { key: 'other', n: other, color: 'rgb(32 26 53 / 0.18)' },
  ].filter((p) => p.n > 0);
  const label = loading ? 'Loading status breakdown' : `Status breakdown: ${counts.completed} completed, ${counts.safety_stopped} safety stop, ${counts.cancelled} cancelled, ${counts.failed} failed${other ? `, ${other} running or queued` : ''}`;
  return (
    <div role="img" aria-label={label} className="flex h-3 gap-[3px] overflow-hidden rounded-full bg-plum/[0.06]">
      {!loading && total > 0 && parts.map((p, i) => (
        <motion.span
          key={p.key}
          className="h-full first:rounded-l-full last:rounded-r-full"
          style={{ background: p.color }}
          initial={reduce ? false : { width: 0 }}
          animate={{ width: `${(p.n / total) * 100}%` }}
          transition={{ duration: 0.9, ease: EASE_OUT, delay: 0.2 + i * 0.08 }}
        />
      ))}
    </div>
  );
}

/** One status count in the ledger (div.relative keeps label and value together). */
function StatusReadout({ label, value, note, color }: { label: string; value: number | null; note: string; color: string }) {
  return (
    <div className="relative min-w-0">
      <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-muted"><span className="h-2.5 w-[3px] rounded-full" style={{ background: color }} aria-hidden />{label}</p>
      <p className="numeral mt-1 text-[26px] leading-8 text-plum"><AnimatedFigure value={value} kind="int" /></p>
      <p className="truncate text-[12px] text-subtle">{note}</p>
    </div>
  );
}

function DateField({ label, value, onChange, min, max }: { label: string; value: string; onChange: (v: string) => void; min?: string; max?: string }) {
  return (
    <label className="text-[12px] font-medium text-muted">
      {label}
      <input
        type="date"
        value={value}
        min={min}
        max={max}
        onChange={(e) => onChange(e.target.value)}
        className={cx('tabular mt-1 block h-9 w-full rounded-full bg-white/75 px-3.5 text-[13px] text-plum ring-1 backdrop-blur-md focus:ring-2 focus:ring-rose/35 focus:outline-none', value ? 'ring-rose/35' : 'ring-plum/[0.09]')}
      />
    </label>
  );
}

function SelectBox({ checked, onChange, label, disabled }: { checked: boolean; onChange: () => void; label: string; disabled?: boolean }) {
  return (
    <input type="checkbox" checked={checked} disabled={disabled} onChange={onChange} aria-label={label} className="relative z-10 size-4 cursor-pointer accent-[#e8577e]" />
  );
}

function VaultTable({ rows, selected, onToggle, onToggleAll, onOpen }: {
  rows: ExperimentRecord[]; selected: string[]; onToggle: (id: string) => void; onToggleAll: (ids: string[]) => void; onOpen: (id: string) => void;
}) {
  const allSelected = rows.length > 0 && rows.every((r) => selected.includes(r.id));
  return (
    <div className="scroll-thin relative overflow-x-auto">
      <table className="w-full min-w-[880px] text-[13px]">
        <caption className="sr-only">Stored experiments</caption>
        <thead>
          <tr className="border-b border-plum/[0.08] text-left text-[12px] font-medium text-subtle">
            <th scope="col" className="w-10 py-2.5 pr-2 pl-1">
              <SelectBox checked={allSelected} onChange={() => onToggleAll(allSelected ? [] : rows.map((r) => r.id))} label="Select all shown" />
            </th>
            <th scope="col" className="py-2.5 pr-4">Experiment</th>
            <th scope="col" className="py-2.5 pr-4">Status</th>
            <th scope="col" className="py-2.5 pr-4">Load</th>
            <th scope="col" className="py-2.5 pr-4 text-right">P50 · P99</th>
            <th scope="col" className="py-2.5 pr-4 text-right" title={`${METRIC_HELP.delivered} ${METRIC_HELP.endToEnd}`}>Delivered · accepted</th>
            <th scope="col" className="py-2.5 pr-4">Source</th>
            <th scope="col" className="py-2.5 pr-1">Created</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const isSel = selected.includes(r.id);
            return (
              <tr key={r.id} className={cx('group relative border-b border-plum/[0.05] transition-colors duration-200 last:border-0 hover:bg-white/70', isSel && 'bg-rose-50/60 shadow-[inset_3px_0_0_#f34f7c] hover:bg-rose-50/80')}>
                <td className="py-3 pr-2 pl-1"><SelectBox checked={isSel} onChange={() => onToggle(r.id)} label={`Select ${r.name}`} /></td>
                <td className="max-w-[320px] py-3 pr-4">
                  <button type="button" onClick={() => onOpen(r.id)} className="block max-w-full text-left after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-rose/30">
                    <span className="block truncate font-medium text-plum group-hover:text-rose-700">{r.name}</span>
                    <span className="font-mono text-[11.5px] text-subtle">{shortId(r.id)}</span>
                  </button>
                </td>
                <td className="py-3 pr-4"><span className="flex flex-wrap items-center gap-1.5"><StatusBadge status={r.status} />{isPartialRecord(r) && <PartialBadge />}</span></td>
                <td className="py-3 pr-4 whitespace-nowrap">
                  <span className="tabular text-plum">{fmtRate(r.config.rate)}</span>
                  <span className="block text-[12px] text-muted">{PATTERN_LABEL[r.config.pattern]} · {r.config.duration_ms >= 1000 ? `${r.config.duration_ms / 1000} s` : `${r.config.duration_ms} ms`}</span>
                </td>
                <td className="tabular py-3 pr-4 text-right font-mono whitespace-nowrap text-plum">
                  {r.summary ? <>{fmtUs(r.summary.latency_p50_us)} · {fmtUs(r.summary.latency_p99_us)}</> : <span className="font-sans text-muted">no result</span>}
                </td>
                <td className="tabular py-3 pr-4 text-right font-mono text-plum">
                  {r.summary ? fmtPct(r.summary.delivery_ratio, 2) : '—'}
                  {/* Delivery is received / sent OK; end-to-end success and rejected sends must stay visible beside it. */}
                  {r.summary && <span className="block font-sans text-[12px] whitespace-nowrap text-muted">{fmtPct(endToEndRatio(r.summary), 2)} end-to-end</span>}
                  {!!r.summary?.send_failed && <span className="block font-sans text-[12px] whitespace-nowrap text-gold-800">{fmtInt(r.summary.send_failed)} send failed</span>}
                </td>
                <td className="py-3 pr-4"><DataSourceBadge source={r.data_source} compact /></td>
                <td className="tabular py-3 pr-1 whitespace-nowrap text-muted">{fmtDateTime(r.created_at)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function VaultCards({ rows, selected, onToggle, onOpen }: { rows: ExperimentRecord[]; selected: string[]; onToggle: (id: string) => void; onOpen: (id: string) => void }) {
  const reduce = useReducedMotion();
  return (
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
      {rows.map((r, i) => {
        const isSel = selected.includes(r.id);
        return (
          <motion.li
            key={r.id}
            initial={reduce ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: DURATION.card, ease: EASE_OUT, delay: Math.min(i * 0.04, 0.4) }}
            className={cx(
              'group relative flex flex-col rounded-[1.25rem] bg-white/72 p-4 shadow-[inset_0_1px_0_#fff,0_1px_2px_rgb(55_36_92/0.05)] backdrop-blur-md transition-[box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:shadow-[inset_0_1px_0_#fff,0_18px_32px_-22px_rgb(55_36_92/0.45)]',
              isSel ? 'ring-2 ring-rose/40' : 'ring-1 ring-plum/[0.07]',
            )}
          >
            <div className="flex items-start justify-between gap-2">
              <button type="button" onClick={() => onOpen(r.id)} className="min-w-0 text-left after:absolute after:inset-0 after:rounded-tile focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-rose/30">
                <span className="block truncate text-[14px] font-semibold text-plum group-hover:text-rose-700">{r.name}</span>
                <span className="font-mono text-[11.5px] text-subtle">{shortId(r.id)}</span>
              </button>
              <SelectBox checked={isSel} onChange={() => onToggle(r.id)} label={`Select ${r.name}`} />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <StatusBadge status={r.status} />
              {isPartialRecord(r) && <PartialBadge />}
              <DataSourceBadge source={r.data_source} compact />
            </div>
            <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-plum/[0.06] pt-3 text-[12px]">
              <div><dt className="text-muted">P99</dt><dd className="tabular mt-0.5 font-mono font-semibold text-plum">{fmtUs(r.summary?.latency_p99_us)}</dd></div>
              <div><dt className="text-muted">Rate</dt><dd className="tabular mt-0.5 font-mono font-semibold text-plum">{fmtRate(r.config.rate)}</dd></div>
              <div title={`${METRIC_HELP.delivered} ${METRIC_HELP.endToEnd}`}><dt className="text-muted">Delivered · accepted</dt><dd className="tabular mt-0.5 font-mono font-semibold text-plum">{r.summary ? fmtPct(r.summary.delivery_ratio, 1) : '—'}{r.summary && <span className="block font-sans font-normal text-muted">{fmtPct(endToEndRatio(r.summary), 1)} end-to-end</span>}{!!r.summary?.send_failed && <span className="block font-sans font-normal text-gold-800">{fmtInt(r.summary.send_failed)} send failed</span>}</dd></div>
            </dl>
            <p className="mt-3 text-[12px] text-subtle">{PATTERN_LABEL[r.config.pattern]} · {fmtDateTime(r.created_at)}</p>
          </motion.li>
        );
      })}
    </ul>
  );
}
