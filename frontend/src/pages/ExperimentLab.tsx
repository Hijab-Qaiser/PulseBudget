import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { CircleStop, Cpu, Play, RotateCcw, Sparkles, TriangleExclamationPoint, X } from 'lucide-react';
import { api, ApiError, fieldIssues } from '../api/client';
import { isTerminal, type AdvisorReport, type ExecutionMode, type ExperimentConfig, type ExperimentRecord, type MetricsResponse, type Scenario } from '../api/types';
import { initialStreamState } from '../api/useExperimentStream';
import { useLabSession } from '../context/LabSession';
import { useSystemStatus } from '../context/SystemStatus';
import { DEFAULT_CONFIG, configsEqual, toRequestConfig, validateConfig } from '../lib/experimentConfig';
import { buildPatternPreview } from '../lib/patternPreview';
import { eventToLog, type LogLine } from '../lib/logs';
import { fmtMs } from '../lib/format';
import { cx } from '../lib/cx';
import { stagger } from '../lib/motion';
import { useToast } from '../context/Toast';
import { TopBar } from '../components/layout/TopBar';
import { Card, CardHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { DataSourceBadge, Pill } from '../components/ui/Badges';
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

  return (
    <>
      <TopBar
        eyebrow="02 — EXPERIMENT"
        title="Experiment Lab"
        description="Configure, run and monitor pulse stress experiments on the QNX guest."
        dataSource={<DataSourceBadge source={record ? record.data_source : mode} />}
        action={viewingFinished ? <Button variant="secondary" icon={X} onClick={closeRun}>Close run</Button> : undefined}
      />

      {incoming && !runId && (
        <Notice tone="sky" className="mb-4" title={incoming.rerun ? 'Re-run prepared' : 'Advisor suggestion loaded'}>
          {incoming.rerun
            ? <>The configuration of “{incoming.rerun.name}” is loaded. Starting creates a <span className="font-semibold">new</span> experiment with fresh measurements; the original run is unchanged.</>
            : <>The suggested parameters are applied to the configuration below. Review them, then start when ready. Nothing runs automatically.</>}
        </Notice>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:gap-6">
        {/* Left: configuration ------------------------------------------------ */}
        <div className="min-w-0 space-y-4 lg:col-span-7 lg:space-y-6 2xl:col-span-8">
          <Card surface="open" aria-label="Scenario presets" delay={stagger(0)}>
            <CardHeader
              eyebrow="A — PRESET"
              title="Choose a workload"
              subtitle="Presets come from the backend. Selecting one fills the configuration; every parameter stays editable."
            />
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
            {scenarios[0]?.disclaimer && <p className="mt-3 text-[12px] text-subtle">{scenarios[0].disclaimer}</p>}
          </Card>

          <Card id="lab-config" className="scroll-mt-6" aria-label="Experiment configuration" delay={stagger(1)}>
            <CardHeader
              eyebrow="B — PARAMETERS"
              title="Configuration"
              subtitle={formLocked ? 'Locked while the experiment runs' : 'Ranges mirror the backend model; the server re-validates every request.'}
              action={modified && !formLocked ? <Pill className="bg-coral-50 text-coral-700 ring-coral/20">edited</Pill> : undefined}
            />
            <ConfigForm
              name={name}
              onNameChange={setName}
              config={config}
              onChange={patch}
              validation={validation}
              serverErrors={serverErrors}
              disabled={formLocked}
            />
          </Card>

          <Card surface="glass" aria-label="Stress pattern preview" delay={stagger(2)}>
            <CardHeader
              eyebrow="C — SCHEDULE"
              title="Stress pattern preview"
              subtitle={preview ? `Scheduled pulses per ${fmtMs(preview.binMs) === '0 ms' ? `${preview.binMs.toFixed(2)} ms` : fmtMs(preview.binMs)} bucket${preview.zoomed ? ` · first ${fmtMs(preview.windowMs)} of ${fmtMs(config.duration_ms)} shown` : ''}` : 'Enter valid rate and duration values'}
              action={<Pill className="bg-lavender-50 text-lavender-700 ring-lavender/20">configuration preview · not measured</Pill>}
            />
            <div className="h-[170px]">
              {preview ? <PatternPreviewChart preview={preview} /> : <div className="grid h-full place-items-center text-xs text-muted">No preview for the current values.</div>}
            </div>
          </Card>
        </div>

        {/* Right: sticky run panel ------------------------------------------- */}
        <div className="min-w-0 lg:col-span-5 2xl:col-span-4">
          <Card
            aria-label="Run controls"
            delay={stagger(1)}
            surface="glass"
            tone={mode === 'synthetic_preview' ? 'gold' : undefined}
            className="scroll-thin lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto"
          >
            <CardHeader eyebrow="D — RUN" title="Run on the guest" subtitle="One experiment at a time; nothing starts on its own." />

            <div className="mb-4">
              <p className="mb-1.5 text-[12.5px] font-semibold text-plum">Execution target</p>
              <Segmented<ExecutionMode>
                label="Execution target"
                value={mode}
                disabled={formLocked}
                className="w-full"
                onChange={setMode}
                options={[
                  { value: 'qnx', label: <><Cpu className="size-3.5" aria-hidden /> Real QNX</> },
                  {
                    value: 'synthetic_preview',
                    label: <><Sparkles className="size-3.5" aria-hidden /> Synthetic preview</>,
                    disabled: !health?.synthetic_preview_enabled,
                    title: health?.synthetic_preview_enabled ? 'Simulated offline: never QNX data' : 'Disabled on the backend (PB_ENABLE_SYNTHETIC_PREVIEW=false)',
                  },
                ]}
              />
              {mode === 'synthetic_preview' && (
                <p className="mt-2 rounded-xl bg-gold-50 px-3 py-2 text-[12px] text-gold-800 ring-1 ring-gold/30 ring-inset" role="note">
                  Synthetic preview simulates results without a QNX target. Results are labelled synthetic everywhere and are not measurements.
                </p>
              )}
            </div>

            {mode === 'qnx' && health && qnxLevel !== 'connected' && (
              <Notice
                tone="rose"
                role="status"
                icon={TriangleExclamationPoint}
                className="mb-4"
                title={qnxLevel === 'not_configured' ? 'QNX guest not configured' : qnxLevel === 'disconnected' ? 'QNX guest disconnected' : 'Checking the QNX connection…'}
                action={<Button size="sm" variant="secondary" loading={qnxChecking} onClick={() => void checkQnx()}>Check again</Button>}
              >
                Real experiments need a verified SSH connection to the guest. You can still prepare a configuration; starting stays disabled until the
                backend confirms the connection. The Lab never falls back to synthetic data.
              </Notice>
            )}

            <div className="grid grid-cols-2 gap-2">
              <Button variant="primary" size="lg" icon={Play} className="col-span-2" onClick={() => void start()} disabled={!canStart} loading={submitting}>
                Start Experiment
              </Button>
              <Button variant="danger" icon={CircleStop} onClick={() => setCancelOpen(true)} disabled={!active || submitting || !runId || cancelling}>
                Cancel
              </Button>
              <Button variant="secondary" icon={RotateCcw} onClick={reset} disabled={formLocked || !modified} title="Restore the selected preset (or defaults)">
                Reset
              </Button>
            </div>
            {blockers.length > 0 && !active && (
              <ul className="mt-3 space-y-1 text-[12px] text-muted" aria-label="Why starting is disabled">
                {blockers.map((b) => <li key={b} className="flex items-start gap-2"><span className="mt-[7px] size-1 shrink-0 rounded-full bg-subtle" aria-hidden />{b}</li>)}
              </ul>
            )}
            {submitError && (
              <ErrorState
                className="mt-3"
                error={submitError}
                title="Experiment not started"
                action={activeIdFromConflict ? <Button size="sm" onClick={() => setParams({ run: activeIdFromConflict })}>Open the active experiment</Button> : undefined}
              />
            )}
            {cancelError && <ErrorState className="mt-3" error={cancelError} title="Cancellation failed" />}
            {recordError && <ErrorState className="mt-3" error={recordError} title="Could not load this experiment" />}

            <div className="mt-5" />

            <LiveMonitor
              record={record}
              status={status}
              connection={stream.connection}
              progress={stream.progress}
              latest={stream.latestProgress}
              final={metrics?.data?.measured ?? null}
            />
          </Card>
        </div>
      </div>

      <div className={cx('mt-4 grid grid-cols-1 gap-4 lg:mt-6 lg:gap-6', finalRecord && '2xl:grid-cols-12')}>
        {finalRecord && (
          <div className="min-w-0 2xl:col-span-8">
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
          </div>
        )}
        <div className={cx('min-w-0', finalRecord && '2xl:col-span-4')}>
          <LogConsole lines={logs} />
        </div>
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
        <span className="font-semibold text-plum"> cancelled</span>.
      </ConfirmDialog>
    </>
  );
}
