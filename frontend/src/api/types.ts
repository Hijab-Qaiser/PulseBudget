// Types mirroring the FastAPI/Pydantic models in backend/app/models (API v1.0.0).
// Keep in sync with docs/API.md; do not add fields the backend does not send.

/** `safety_stopped`: the engine produced a result, but its safety mechanism (or the pulse cap) ended the send window early. */
export type ExperimentStatus = 'queued' | 'running' | 'completed' | 'safety_stopped' | 'failed' | 'cancelled';
export type ExecutionMode = 'qnx' | 'synthetic_preview';
/** `qnx_native_engine` = real guest measurement; `synthetic` = simulated preview, never QNX data. */
export type DataSource = 'qnx_native_engine' | 'synthetic';
export type Pattern = 'constant' | 'burst' | 'ramp';
export type Pacing = 'sleep' | 'spin';

export const TERMINAL_STATUSES: readonly ExperimentStatus[] = ['completed', 'safety_stopped', 'failed', 'cancelled'];
export const isTerminal = (s: ExperimentStatus): boolean => TERMINAL_STATUSES.includes(s);

export interface ErrorBody {
  code: string;
  message: string;
  details?: unknown;
}

export interface ItemList<T> {
  items: T[];
  total: number;
}

export interface ExperimentConfig {
  pattern: Pattern;
  rate: number;
  ramp_start_rate: number | null;
  duration_ms: number;
  burst_size: number;
  pulse_priority: number;
  receiver_delay_us: number;
  deadline_us: number;
  drain_timeout_ms: number;
  receive_timeout_ms: number;
  interval_ms: number;
  max_pulses: number;
  max_outstanding: number;
  eagain_abort: number;
  pool_size: number;
  pool_rearm: number;
  fixed_priority: boolean;
  sender_thread_priority: number;
  receiver_thread_priority: number;
  sample_limit: number;
  pacing: Pacing;
}

export interface ExperimentCreate {
  name: string;
  description?: string | null;
  scenario_id?: string | null;
  execution_mode: ExecutionMode;
  config?: ExperimentConfig;
}

export interface ExperimentSummaryMetrics {
  attempted: number | null;
  sent_ok: number | null;
  received: number | null;
  send_failed: number | null;
  /** received / sent OK: delivery among accepted pulses. */
  delivery_ratio: number | null;
  /** received / attempted: end-to-end success among every send attempt. Absent in records older than this field. */
  end_to_end_ratio?: number | null;
  target_average_rate?: number | null;
  /** Engine send_rate: sent OK / active send window (start to the sender's last send). */
  send_rate: number | null;
  /** sent OK / configured send window; null when the run ended early. */
  overall_send_rate?: number | null;
  /** Engine safety stop reason, or `pulse_cap_reached`; null for a full run. */
  stop_reason?: string | null;
  latency_p50_us: number | null;
  latency_p99_us: number | null;
  deadline_violations: number | null;
}

export interface ExperimentRecord {
  id: string;
  name: string;
  description: string | null;
  scenario_id: string | null;
  status: ExperimentStatus;
  execution_mode: ExecutionMode;
  data_source: DataSource;
  config: ExperimentConfig;
  created_at: string;
  updated_at: string;
  started_at: string | null;
  finished_at: string | null;
  error: ErrorBody | null;
  warnings: string[];
  environment: Record<string, unknown> | null;
  engine_version: string | null;
  engine_exit_code: number | null;
  engine_status: string | null;
  has_result: boolean;
  summary: ExperimentSummaryMetrics | null;
  remote: Record<string, unknown> | null;
}

export interface LatencyUs {
  count: number;
  min: number | null;
  max: number | null;
  mean: number | null;
  stddev: number | null;
  p50: number | null;
  p90: number | null;
  p95: number | null;
  p99: number | null;
  p999: number | null;
}

export interface ErrnoCount {
  errno: number;
  name: string;
  message?: string | null;
  count: number;
}

export interface MeasuredMetrics {
  attempted: number;
  sent_ok: number;
  send_failed: number;
  received: number;
  not_observed_before_drain_timeout: number;
  duplicates: number;
  unknown_sequence: number;
  send_errors: ErrnoCount[];
  receive_errors: ErrnoCount[];
  target_average_rate: number;
  attempt_rate: number | null;
  send_rate: number | null;
  receive_rate: number | null;
  latency_us: LatencyUs;
  deadline_threshold_us: number;
  deadline_violations: number;
  peak_outstanding_observed: number;
  pacing_lateness_us?: LatencyUs | null;
  pacing_late_over_1ms?: number | null;
  send_window_actual_ms?: number | null;
  clock_gettime_overhead_ns?: Record<string, unknown> | null;
  pool_exhaustion_notifications?: number | null;
  safety_stop?: string | null;
  pulse_cap_reached: boolean;
  /** Configured send window (duration_ms). */
  send_window_target_ms?: number | null;
}

export interface DerivedMetrics {
  /** received / sent OK: delivery among accepted pulses. */
  delivery_ratio: number | null;
  /** received / attempted: end-to-end success among every send attempt. */
  end_to_end_ratio?: number | null;
  send_failure_rate: number | null;
  eagain_rate: number | null;
  /** Active-window send rate / target average rate. */
  send_rate_vs_target: number | null;
  /** sent OK / configured send window; null when the run ended early. */
  overall_send_rate?: number | null;
  overall_send_rate_vs_target?: number | null;
  /** Engine safety stop reason, or `pulse_cap_reached`; null for a full run. */
  stop_reason?: string | null;
  deadline_violation_ratio: number | null;
  tail_ratio_p99_p50: number | null;
  latency_trend_ratio: number | null;
  outstanding_trend: string | null;
}

export interface EstimatedMetrics {
  receiver_utilization_estimate: number | null;
  receiver_capacity_estimate_pps: number | null;
  notes: string[];
}

export interface IntervalRow {
  index: number;
  start_offset_ns: number;
  attempted: number;
  sent_ok: number;
  send_failed: number;
  eagain?: number;
  received: number;
  deadline_violations?: number;
  peak_outstanding?: number;
  latency_p50_ns?: number | null;
  latency_p99_ns?: number | null;
  latency_max_ns?: number | null;
}

export interface MetricsResponse {
  experiment_id: string;
  status: ExperimentStatus;
  data_source: DataSource;
  engine_status: string | null;
  measured: MeasuredMetrics;
  derived: DerivedMetrics;
  estimates: EstimatedMetrics;
  intervals: IntervalRow[];
  histogram: { unit?: string; upper_bounds_ns?: (number | null)[]; counts?: number[] };
  environment: Record<string, unknown>;
  warnings: string[];
  limitations: string[];
}

export type EvidenceSource = 'measured' | 'derived' | 'estimate' | 'configuration' | 'history';

export interface Evidence {
  metric: string;
  value: unknown;
  threshold?: unknown;
  source: EvidenceSource;
}

export type Severity = 'info' | 'low' | 'medium' | 'high';

export interface Recommendation {
  id: string;
  category: string;
  severity: Severity;
  confidence: 'low' | 'medium' | 'high';
  title: string;
  recommendation: string;
  evidence: Evidence[];
  reasoning: string;
  limitations: string;
  suggested_config?: Partial<ExperimentConfig> | null;
}

export interface OperatingRange {
  criteria: Record<string, unknown>;
  comparable_experiments: number;
  highest_passing_rate: number | null;
  lowest_failing_rate: number | null;
  passing_experiment_ids: string[];
  failing_experiment_ids: string[];
  statement: string;
}

export interface AdvisorReport {
  experiment_id: string;
  data_source: DataSource;
  generated_at: string;
  advisor_version: string;
  recommendations: Recommendation[];
  operating_range: OperatingRange | null;
  disclaimer: string;
}

export interface Scenario {
  id: string;
  name: string;
  category: string;
  description: string;
  workload_notes: string;
  disclaimer: string;
  config: ExperimentConfig;
}

export interface Diagnostic {
  level: 'info' | 'warning' | 'error';
  code: string;
  message: string;
  hint?: string | null;
}

export interface QnxStatus {
  configured: boolean;
  host: string | null;
  port: number;
  username: string | null;
  reachable: boolean;
  authenticated: boolean;
  host_key_verified: boolean;
  engine_deployed: boolean;
  engine_version: string | null;
  round_trip_ms: number | null;
  uname: string | null;
  checked_at: string;
  diagnostics: Diagnostic[];
}

export interface QnxInfo {
  host: string;
  uname: Record<string, string>;
  engine_environment: Record<string, unknown> | null;
  pidin_info: string | null;
  collected_at: string;
  diagnostics: Diagnostic[];
}

export interface DeployResult {
  uploaded: boolean;
  remote_path: string;
  local_path: string;
  sha256: string;
  engine_version: string | null;
  diagnostics: Diagnostic[];
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  app: string;
  version: string;
  time: string;
  data_dir_writable: boolean;
  qnx_configured: boolean;
  local_engine_built: boolean;
  synthetic_preview_enabled: boolean;
  active_experiment_id: string | null;
  /** One line about where this instance runs (e.g. an emulated guest). */
  environment_note?: string | null;
  /** Startup activity, e.g. a baseline set being measured. */
  startup_status?: string | null;
}

// --- Server-Sent Events ---------------------------------------------------

export type StreamEventType =
  | 'state'
  | 'log'
  | 'engine_started'
  | 'progress'
  | 'engine_finished'
  | 'engine_error'
  | 'result'
  | 'error'
  | 'end';

export const STREAM_EVENT_TYPES: readonly StreamEventType[] = [
  'state',
  'log',
  'engine_started',
  'progress',
  'engine_finished',
  'engine_error',
  'result',
  'error',
  'end',
];

export interface StreamEvent<D = Record<string, unknown>> {
  seq: number;
  time: string | null;
  offset_ms: number | null;
  type: StreamEventType;
  data: D;
}

/** Engine counters emitted every ~500 ms (no latency values are streamed). */
export interface ProgressData {
  elapsed_ms: number;
  attempted: number;
  sent_ok: number;
  send_failed: number;
  received: number;
  outstanding: number;
  phase: 'sending' | 'draining' | string;
  synthetic?: boolean;
}

export type ReportFormat = 'json' | 'csv' | 'html';
export type ReportTable = 'summary' | 'intervals' | 'samples';

// --- Comparison (POST /api/compare) — mirrors backend models/analysis.py ----

export type Verdict = 'improvement' | 'regression' | 'unchanged' | 'not_comparable';

export interface CompareRequest {
  baseline_id: string;
  /** 1–10 candidates. */
  candidate_ids: string[];
  tolerance_pct?: number;
}

export interface MetricDelta {
  metric: string;
  unit: string;
  higher_is_better: boolean;
  baseline: number | null;
  candidate: number | null;
  absolute_change: number | null;
  percent_change: number | null;
  verdict: Verdict;
  note?: string | null;
}

export interface ConfigDifference {
  field: string;
  baseline: unknown;
  candidate: unknown;
}

export interface CandidateComparison {
  candidate_id: string;
  candidate_name: string;
  metrics: MetricDelta[];
  config_differences: ConfigDifference[];
  warnings: string[];
  directly_comparable: boolean;
}

export interface ComparisonReport {
  baseline_id: string;
  baseline_name: string;
  tolerance_pct: number;
  comparisons: CandidateComparison[];
  generated_at: string;
}

/** Backend limit: one baseline plus at most 10 candidates. */
export const MAX_COMPARE = 11;

// --- Replay (GET /api/tests/{id}/replay): the recorded timeline, not a re-run ---

export interface ReplayResponse {
  experiment_id: string;
  data_source: DataSource;
  status: ExperimentStatus;
  interval_ms: number;
  send_window_ms: number;
  frames: IntervalRow[];
  samples: { stride?: number; fields?: string; rows?: number[][] };
  events: Record<string, unknown>[];
}
