import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { api, ApiError, fieldIssues } from '../api/client';
import { isTerminal, type AdvisorReport, type ExecutionMode, type ExperimentConfig, type ExperimentRecord, type MetricsResponse, type Scenario } from '../api/types';
import { initialStreamState } from '../api/useExperimentStream';
import { useLabSession } from '../context/LabSession';
import { useSystemStatus } from '../context/SystemStatus';
import { DEFAULT_CONFIG, configsEqual, toRequestConfig, validateConfig } from '../lib/experimentConfig';
import { buildPatternPreview } from '../lib/patternPreview';
import { eventToLog, type LogLine } from '../lib/logs';
import { fmtMs } from '../lib/format';
import { leave, MK, mkStop, mkTo } from '../motion/kit';
import { still } from '../motion/presence';
import { useToast } from '../context/Toast';
import { Divider, Page, PageHeader } from '../components/layout/Page';
import { Card, SectionLabel } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { DataSourceBadge } from '../components/ui/Badges';
import { Segmented } from '../components/ui/Controls';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { ErrorState, Notice } from '../components/ui/States';
import { ScenarioPicker } from '../components/lab/ScenarioPicker';
import { ConfigForm } from '../components/lab/ConfigForm';
import { LiveMonitor } from '../components/lab/LiveMonitor';
import { LogConsole } from '../components/lab/LogConsole';
import { ResultPanel } from '../components/lab/ResultPanel';
import { PatternPreviewChart } from '../components/charts/PatternPreviewChart';

/** Router state other screens use to open the Lab pre-filled (never auto-started). */
export interface LabLocationState {
  /** Re-run: a new experiment with the same configuration as an earlier one. */
  rerun?: { name: string; config: ExperimentConfig; execution_mode: ExecutionMode; scenario_id: string | null; sourceId: string };
  /** Advisor suggestion: configuration fields to apply on top of the defaults. */
  suggestion?: { config: Partial<ExperimentConfig>; fromName?: string };
}

const knownFields = (s: Partial<ExperimentConfig>) =>
  Object.fromEntries(Object.entries(s).filter(([k]) => k in DEFAULT_CONFIG)) as Partial<ExperimentConfig>;

interface Keyed<T> {
  id: string;
  data: T | null;
  error: ApiError | null;
}

const asApiError = (e: unknown) => (e instanceof ApiError ? e : new ApiError(0, 'unknown', String(e)));
const isAbort = (e: unknown) => (e as Error)?.name === 'AbortError';

type StageView = 'plan' | 'run';

const swapParts = (root: HTMLElement | null) => (root ? Array.from(root.querySelectorAll('[data-swap]')) : []);
const ARRIVE: Keyframe[] = [{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }];

/**
 * No bare swaps: when the panel changes what it shows, the old view leaves
 * first and quickly, then the new one arrives. Returns the view to render.
 * A change of mind mid-leave turns round from where things are.
 */
function useSwap<T>(target: T, root: RefObject<HTMLElement | null>): T {
  const [shown, setShown] = useState(target);
  if (shown !== target && still()) setShown(target);
  const leaving = useRef(false);

  useEffect(() => {
    const parts = swapParts(root.current);
    if (shown === target) {
      if (leaving.current) {
        leaving.current = false;
        parts.forEach((el) => mkTo(el, { opacity: '1', transform: 'none' }, { duration: MK.fade, easing: MK.out }));
      }
      return undefined;
    }
    let live = true;
    leaving.current = true;
    void leave(parts).then(() => {
      if (!live) return;
      leaving.current = false;
      setShown(target);
    });
    return () => { live = false; };
  }, [shown, target, root]);

  const mountedOnce = useRef(false);
  useLayoutEffect(() => {
    if (!mountedOnce.current) { mountedOnce.current = true; return; }
    if (still()) return;
    swapParts(root.current).forEach((el) => {
      mkStop(el);
      el.animate(ARRIVE, { duration: 260, easing: MK.out, fill: 'backwards' });
    });
  }, [shown, root]);

  return shown;
}

/** A section that joins a panel already on screen (the result of a run that just finished). */
function Arrive({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (ref.current && !still()) ref.current.animate(ARRIVE, { duration: 260, easing: MK.out, fill: 'backwards' });
  }, []);
  return <div ref={ref} className={className}>{children}</div>;
}

/** Panel heading with its divider: it stays put while the panel's content scrolls under it. */
function PanelHead({ title, subtitle, children, swap }: { title: string; subtitle?: ReactNode; children?: ReactNode; swap?: boolean }) {
  return (
    <div data-head className="flex min-h-[50px] shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-b border-line px-4 py-2.5">
      <div data-swap={swap ? '' : undefined} className="flex min-w-0 flex-1 items-baseline gap-2.5">
        <h2 className="shrink-0 text-[15px] leading-5 font-semibold text-strong">{title}</h2>
        {subtitle && <p className="min-w-0 truncate text-[13px] text-muted">{subtitle}</p>}
      </div>
      {children && <div className="flex max-w-full flex-wrap items-center gap-x-3 gap-y-1.5">{children}</div>}
    </div>
  );
}

export function ExperimentLab() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const toast = useToast();
  // Read once on mount; pre-fills the form but never starts anything.
  const [incoming] = useState<LabLocationState | null>(() => (location.state as LabLocationState | null) ?? null);
  // The run and its event stream live in the shell's LabSession, so leaving the
  // Lab mid-experiment never closes the stream; coming back re-opens that run.
  const session = useLabSession();
  const { track, saveDraft } = session;
  const [draft] = useState(() => (incoming ? null : session.readDraft()));
  const urlRun = params.get('run');
  const [restoreId, setRestoreId] = useState<string | null>(() => (urlRun || incoming ? null : session.runId));
  const runId = urlRun ?? restoreId;
  useEffect(() => {
    if (restoreId && !urlRun && location.pathname === '/lab') setParams({ run: restoreId }, { replace: true });
  }, [restoreId, urlRun, location.pathname, setParams]);
  useEffect(() => {
    if (runId) track(runId);
  }, [runId, track]);
  const { health, qnxLevel, qnxChecking, checkQnx, refreshHealth } = useSystemStatus();

  // --- scenarios -------------------------------------------------------------
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [scenariosLoading, setScenariosLoading] = useState(true);
  const [scenariosError, setScenariosError] = useState<ApiError | null>(null);
  const [scenarioToken, setScenarioToken] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    api.scenarios(ctrl.signal).then(
      (res) => { setScenarios(res.items); setScenariosError(null); setScenariosLoading(false); },
      (e: unknown) => { if (!isAbort(e)) { setScenariosError(asApiError(e)); setScenariosLoading(false); } },
    );
    return () => ctrl.abort();
  }, [scenarioToken]);
  const retryScenarios = () => { setScenariosLoading(true); setScenarioToken((n) => n + 1); };

  // --- configuration -----------------------------------------------------------
  const [scenarioId, setScenarioId] = useState<string | null>(() => incoming?.rerun?.scenario_id ?? draft?.scenarioId ?? null);
  const [baseConfig, setBaseConfig] = useState<ExperimentConfig>(() =>
    incoming?.rerun ? { ...DEFAULT_CONFIG, ...knownFields(incoming.rerun.config) } : draft?.baseConfig ?? DEFAULT_CONFIG);
  const [config, setConfig] = useState<ExperimentConfig>(() =>
    incoming?.rerun ? { ...DEFAULT_CONFIG, ...knownFields(incoming.rerun.config) }
      : incoming?.suggestion ? { ...DEFAULT_CONFIG, ...knownFields(incoming.suggestion.config) } : draft?.config ?? DEFAULT_CONFIG);
  const [name, setName] = useState(() =>
    incoming?.rerun ? `Re-run: ${incoming.rerun.name}`.slice(0, 120)
      : incoming?.suggestion ? `Follow-up: ${incoming.suggestion.fromName ?? 'advisor suggestion'}`.slice(0, 120) : draft?.name ?? 'Custom experiment');
  const [mode, setMode] = useState<ExecutionMode>(() => incoming?.rerun?.execution_mode ?? draft?.mode ?? 'qnx');
  useEffect(() => {
    saveDraft({ scenarioId, baseConfig, config, name, mode });
  }, [saveDraft, scenarioId, baseConfig, config, name, mode]);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<ApiError | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const validation = useMemo(() => validateConfig(config), [config]);
  const preview = useMemo(() => buildPatternPreview(config), [config]);
  const modified = !configsEqual(config, baseConfig);
  const nameValid = name.trim().length > 0 && name.length <= 120;

  const patch = (p: Partial<ExperimentConfig>) => {
    setConfig((c) => ({ ...c, ...p }));
    setServerErrors((errs) => {
      const next = { ...errs };
      for (const k of Object.keys(p)) delete next[k];
      return next;
    });
  };

  const selectScenario = (s: Scenario) => {
    setScenarioId(s.id);
    setBaseConfig(s.config);
    setConfig(s.config);
    setName(s.name);
    setServerErrors({});
    setSubmitError(null);
  };

  // --- run state ----------------------------------------------------------------
  const stream = runId && session.runId === runId ? session.stream : initialStreamState;
  const [recordState, setRecordState] = useState<Keyed<ExperimentRecord> | null>(null);
  const [metricsState, setMetricsState] = useState<Keyed<MetricsResponse> | null>(null);
  const [advisorState, setAdvisorState] = useState<Keyed<AdvisorReport> | null>(null);
  const record = recordState && recordState.id === runId ? recordState.data : null;
  const recordError = recordState && recordState.id === runId ? recordState.error : null;

  // A finished record is authoritative: the replayed event history of an older run can carry the status it was
  // given at the time (for example 'completed' for a run since reclassified as 'safety_stopped').
  const status = record && isTerminal(record.status) ? record.status : stream.status ?? record?.status ?? null;
  const streamDone = stream.connection === 'ended' || (status !== null && isTerminal(status));

  // Experiment details: on selection and again when the run finishes (final summary/error).
  useEffect(() => {
    if (!runId) return undefined;
    const ctrl = new AbortController();
    api.getExperiment(runId, ctrl.signal).then(
      (data) => setRecordState({ id: runId, data, error: null }),
      (e: unknown) => { if (!isAbort(e)) setRecordState({ id: runId, data: null, error: asApiError(e) }); },
    );
    return () => ctrl.abort();
  }, [runId, streamDone]);

  // A run the backend does not know has no event stream either: stop tracking it, or the
  // stream hook keeps reconnecting to a 404 in the background.
  const runMissing = recordError?.status === 404;
  useEffect(() => {
    if (runMissing && runId && session.runId === runId) track(null);
  }, [runMissing, runId, session.runId, track]);

  const finalRecord = record && isTerminal(record.status) ? record : null;
  const wantsResults = !!finalRecord?.has_result;
  useEffect(() => {
    if (!runId || !wantsResults) return undefined;
    const ctrl = new AbortController();
    api.metrics(runId, ctrl.signal).then(
      (data) => setMetricsState({ id: runId, data, error: null }),
      (e: unknown) => { if (!isAbort(e)) setMetricsState({ id: runId, data: null, error: asApiError(e) }); },
    );
    api.advisor(runId, ctrl.signal).then(
      (data) => setAdvisorState({ id: runId, data, error: null }),
      (e: unknown) => { if (!isAbort(e)) setAdvisorState({ id: runId, data: null, error: asApiError(e) }); },
    );
    return () => ctrl.abort();
  }, [runId, wantsResults]);

  const metrics = metricsState?.id === runId ? metricsState : null;
  const advisor = advisorState?.id === runId ? advisorState : null;

  // Announce terminal transitions observed live (not when opening an old run).
  const prevStatus = useRef<{ id: string | null; status: typeof status }>({ id: runId, status });
  useEffect(() => {
    const prev = prevStatus.current;
    prevStatus.current = { id: runId, status };
    if (prev.id !== runId || !prev.status || isTerminal(prev.status) || !status || !isTerminal(status)) return;
    if (status === 'completed') toast({ tone: 'success', title: 'Experiment completed', body: 'Final measurements are loading below.' });
    else if (status === 'safety_stopped') toast({ tone: 'info', title: 'Stopped by safety limit', body: 'The engine ended the send window early. Results are partial; the result panel names the stop reason.' });
    else if (status === 'cancelled') toast({ tone: 'info', title: 'Experiment cancelled', body: 'Results cover only the pulses sent before the stop and are marked partial.' });
    else if (status === 'failed') toast({ tone: 'error', title: 'Experiment failed', body: 'See the result panel and technical log for details.' });
  }, [runId, status, toast]);

  // Keep health (active experiment id) fresh around state changes.
  useEffect(() => {
    if (status) void refreshHealth();
  }, [status, refreshHealth]);

  // Attach to an experiment that is already active when the Lab opens.
  const attached = useRef(false);
  useEffect(() => {
    if (attached.current || runId || !health) return;
    attached.current = true;
    if (health.active_experiment_id) setParams({ run: health.active_experiment_id }, { replace: true });
  }, [health, runId, setParams]);

  const active = submitting || status === 'queued' || status === 'running';
  useEffect(() => {
    if (!active) submittingRef.current = false;
  }, [active]);
  const busyElsewhere = !!health?.active_experiment_id && health.active_experiment_id !== runId;

  // --- readiness ------------------------------------------------------------------
  const blockers: string[] = [];
  if (!health) blockers.push('The backend is not reachable.');
  if (mode === 'qnx' && health) {
    if (qnxLevel === 'not_configured') blockers.push('No QNX guest is configured in backend/.env.');
    else if (qnxLevel === 'disconnected') blockers.push('The QNX guest is not reachable or SSH verification failed.');
    else if (qnxLevel === 'checking' || qnxLevel === 'unknown') blockers.push('Waiting for the QNX connection check.');
  }
  if (mode === 'synthetic_preview' && health && !health.synthetic_preview_enabled) blockers.push('Synthetic preview is disabled on the backend.');
  if (busyElsewhere) blockers.push('Another experiment is already running (one at a time).');
  if (!validation.valid || !nameValid) blockers.push('Fix the highlighted configuration fields.');
  const canStart = !active && blockers.length === 0;

  const start = async () => {
    if (submittingRef.current || !canStart) return; // guards double clicks before re-render
    submittingRef.current = true;
    let submitted = false;
    setSubmitting(true);
    setSubmitError(null);
    setServerErrors({});
    try {
      const rec = await api.createExperiment({
        name: name.trim(),
        scenario_id: scenarioId,
        execution_mode: mode,
        config: toRequestConfig(config),
      });
      setRecordState({ id: rec.id, data: rec, error: null });
      setParams({ run: rec.id });
      void refreshHealth();
      // Keep the guard engaged: it is released by the effect below once the run
      // is no longer active, so a click handled before the re-render cannot POST again.
      submitted = true;
    } catch (e) {
      const err = asApiError(e);
      setSubmitError(err);
      const issues = fieldIssues(err);
      if (issues.length) setServerErrors(Object.fromEntries(issues.map((i) => [i.field, i.message])));
    } finally {
      if (!submitted) submittingRef.current = false;
      setSubmitting(false);
    }
  };

  // --- cancellation -------------------------------------------------------------------
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<ApiError | null>(null);
  const cancel = async () => {
    if (!runId) return;
    setCancelling(true);
    setCancelError(null);
    try {
      await api.cancelExperiment(runId);
    } catch (e) {
      setCancelError(asApiError(e));
    } finally {
      setCancelling(false);
      setCancelOpen(false);
    }
  };

  const closeRun = () => {
    setRestoreId(null);
    track(null);
    setParams({});
  };

  const reset = () => {
    setConfig(baseConfig);
    setServerErrors({});
    setSubmitError(null);
  };

  const applySuggestion = (s: Partial<ExperimentConfig>) => {
    setConfig((c) => ({ ...c, ...knownFields(s) }));
    setName((n) => (n.startsWith('Follow-up: ') ? n : `Follow-up: ${n}`.slice(0, 120)));
    document.getElementById('lab-config')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const logs: LogLine[] = useMemo(
    () => stream.events.map(eventToLog).filter((l): l is LogLine => l !== null),
    [stream.events],
  );
  const activeIdFromConflict = (submitError?.details as { active_experiment_id?: string } | undefined)?.active_experiment_id;
  const formLocked = active;

  const viewingFinished = !!runId && !active;

  // --- what the run panel shows ----------------------------------------------------------
  // It follows the run (schedule before, the run once there is one); the switch in its
  // header overrides that for the run on screen.
  const [pick, setPick] = useState<{ run: string | null; view: StageView } | null>(null);
  const view: StageView = record ? (pick && pick.run === runId ? pick.view : 'run') : 'plan';
  const stage = useRef<HTMLDivElement>(null);
  const shown = useSwap(view, stage);
  const bucket = preview
    ? `Scheduled pulses per ${fmtMs(preview.binMs) === '0 ms' ? `${preview.binMs.toFixed(2)} ms` : fmtMs(preview.binMs)} bucket${preview.zoomed ? ` · first ${fmtMs(preview.windowMs)} of ${fmtMs(config.duration_ms)} shown` : ''}`
    : 'Enter valid rate and duration values';

  return (
    <Page fit>
      <PageHeader title="Experiment Lab">
        <Segmented<ExecutionMode>
          label="Execution target"
          value={mode}
          disabled={formLocked}
          onChange={setMode}
          options={[
            { value: 'qnx', label: 'Real QNX' },
            {
              value: 'synthetic_preview',
              label: 'Synthetic preview',
              disabled: !health?.synthetic_preview_enabled,
              title: health?.synthetic_preview_enabled ? 'Simulated offline: never QNX data' : 'Disabled on the backend (PB_ENABLE_SYNTHETIC_PREVIEW=false)',
            },
          ]}
        />
        <Divider />
        <Button variant="ghost" onClick={reset} disabled={formLocked || !modified} title="Restore the selected preset (or defaults)">Reset</Button>
        {viewingFinished && <Button variant="secondary" onClick={closeRun}>Close run</Button>}
        <Button variant="primary" onClick={() => void start()} disabled={!canStart} loading={submitting}>Start experiment</Button>
      </PageHeader>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 xl:grid-cols-2 xl:grid-rows-[minmax(0,1fr)]">
        {/* Left: what to run -------------------------------------------------- */}
        <Card id="lab-config" flush aria-label="Experiment configuration" className="flex scroll-mt-4 flex-col xl:min-h-0">
          <PanelHead title="Configuration" subtitle={formLocked ? 'Locked while the experiment runs' : modified ? 'edited' : undefined} />
          <div className="scroll-thin scroll-fade min-h-0 flex-1 p-4 xl:overflow-y-auto">
            <SectionLabel>Preset</SectionLabel>
            <ScenarioPicker
              scenarios={scenarios}
              loading={scenariosLoading}
              error={scenariosError}
              selectedId={scenarioId}
              modified={modified}
              disabled={formLocked}
              onSelect={selectScenario}
              onRetry={retryScenarios}
            />
            {scenarios[0]?.disclaimer && <p className="mt-2 text-[13px] leading-snug text-quiet">{scenarios[0].disclaimer}</p>}
            <div className="mt-5 border-t border-line pt-5">
              <ConfigForm
                name={name}
                onNameChange={setName}
                config={config}
                onChange={patch}
                validation={validation}
                serverErrors={serverErrors}
                disabled={formLocked}
              />
            </div>
          </div>
        </Card>

        {/* Right: the run. Schedule before it starts, then the run itself. ------ */}
        <Card flush aria-label="Run" className="flex flex-col xl:min-h-0">
          <div ref={stage} className="contents">
            <PanelHead
              swap
              title={shown === 'plan' ? 'Schedule' : 'Run'}
              subtitle={shown === 'plan' ? 'Configuration preview · not measured' : record ? `“${record.name}”` : undefined}
            >
              {record && shown === 'run' && <DataSourceBadge source={record.data_source} />}
              {record && (
                <Segmented<StageView>
                  label="Run panel view"
                  size="sm"
                  value={view}
                  onChange={(v) => setPick({ run: runId, view: v })}
                  options={[{ value: 'plan', label: 'Schedule' }, { value: 'run', label: 'Run' }]}
                />
              )}
              {/* Cancel lives here, away from Start, so a second click on Start can never land on it. */}
              {active && runId && (
                <Button size="sm" variant="danger" onClick={() => setCancelOpen(true)} disabled={submitting || cancelling}>Cancel</Button>
              )}
            </PanelHead>

            <div className="scroll-thin scroll-fade flex min-h-0 flex-1 flex-col xl:overflow-y-auto">
              <div className="shrink-0 space-y-3 px-4 pt-4 empty:hidden">
                {incoming && !runId && (
                  <Notice tone="plain" title={incoming.rerun ? 'Re-run prepared' : 'Advisor suggestion loaded'}>
                    {incoming.rerun
                      ? <>The configuration of “{incoming.rerun.name}” is loaded. Starting creates a <span className="font-semibold">new</span> experiment with fresh measurements; the original run is unchanged.</>
                      : <>The suggested parameters are applied to the configuration. Review them, then start when ready. Nothing runs automatically.</>}
                  </Notice>
                )}
                {mode === 'synthetic_preview' && (
                  <Notice tone="warn" title="Synthetic preview">
                    Synthetic preview simulates results without a QNX target. Results are labelled synthetic everywhere and are not measurements.
                  </Notice>
                )}
                {mode === 'qnx' && health && qnxLevel !== 'connected' && (
                  <Notice
                    tone="bad"
                    role="status"
                    title={qnxLevel === 'not_configured' ? 'QNX guest not configured' : qnxLevel === 'disconnected' ? 'QNX guest disconnected' : 'Checking the QNX connection…'}
                    action={<Button size="sm" variant="secondary" loading={qnxChecking} onClick={() => void checkQnx()}>Check again</Button>}
                  >
                    Real experiments need a verified SSH connection to the guest. You can still prepare a configuration; starting stays disabled until the
                    backend confirms the connection. The Lab never falls back to synthetic data.
                  </Notice>
                )}
                {blockers.length > 0 && !active && (
                  <ul className="space-y-0.5 text-[13px] leading-snug text-muted" aria-label="Why starting is disabled">
                    {blockers.map((b) => <li key={b}>{b}</li>)}
                  </ul>
                )}
                {submitError && (
                  <ErrorState
                    error={submitError}
                    title="Experiment not started"
                    action={activeIdFromConflict ? <Button size="sm" onClick={() => setParams({ run: activeIdFromConflict })}>Open the active experiment</Button> : undefined}
                  />
                )}
                {cancelError && <ErrorState error={cancelError} title="Cancellation failed" />}
                {recordError && <ErrorState error={recordError} title="Could not load this experiment" />}
              </div>

              <div data-swap className="flex flex-1 flex-col">
                {shown === 'plan' ? (
                  <div className="flex flex-1 flex-col p-4">
                    <div className="relative min-h-[220px] flex-1">
                      <div className="absolute inset-0">
                        {preview ? <PatternPreviewChart preview={preview} /> : <p className="grid h-full place-items-center text-[13.5px] text-muted">No preview for the current values.</p>}
                      </div>
                    </div>
                    <p className="tabular mt-2 text-[13px] text-muted">{bucket}</p>
                    {!record && (
                      <div className="-mx-4 mt-4 border-t border-line px-4 pt-3.5">
                        <LiveMonitor record={null} status={status} connection={stream.connection} progress={stream.progress} latest={stream.latestProgress} />
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="p-4">
                      <LiveMonitor
                        record={record}
                        status={status}
                        connection={stream.connection}
                        progress={stream.progress}
                        latest={stream.latestProgress}
                        final={metrics?.data?.measured ?? null}
                      />
                    </div>
                    {finalRecord && (
                      <Arrive className="border-t border-line p-4">
                        <ResultPanel
                          record={finalRecord}
                          metrics={metrics?.data ?? null}
                          metricsError={metrics?.error ?? null}
                          metricsLoading={wantsResults && !metrics}
                          advisor={advisor?.data ?? null}
                          advisorError={advisor?.error ?? null}
                          advisorLoading={wantsResults && !advisor}
                          onApplySuggestion={applySuggestion}
                          applyDisabled={active}
                        />
                      </Arrive>
                    )}
                    <LogConsole lines={logs} className="border-t border-line p-4" />
                  </>
                )}
              </div>
            </div>
          </div>
        </Card>
      </div>

      <ConfirmDialog
        open={cancelOpen}
        title="Cancel this experiment?"
        confirmLabel="Cancel experiment"
        busy={cancelling}
        onConfirm={() => void cancel()}
        onClose={() => !cancelling && setCancelOpen(false)}
      >
        The engine on the guest receives SIGTERM, stops sending, drains briefly and still returns partial results. The final state is reported as
        <span className="font-semibold text-strong"> cancelled</span>.
      </ConfirmDialog>
    </Page>
  );
}
