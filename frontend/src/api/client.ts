// Central, strongly typed client for the PulseBudget FastAPI backend.
// Every request goes through `request`, which converts the backend's
// {"error": {code, message, details}} envelope into an ApiError.

import type {
  AdvisorReport,
  CompareRequest,
  ComparisonReport,
  DeployResult,
  ExperimentCreate,
  ExperimentRecord,
  ExperimentStatus,
  HealthResponse,
  ItemList,
  MetricsResponse,
  QnxInfo,
  QnxStatus,
  ReplayResponse,
  ReportFormat,
  ReportTable,
  Scenario,
} from './types';

/** Empty = same origin (the Vite dev/preview server proxies /api to the backend). */
export const API_BASE: string = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  /** True when the request never reached the backend. */
  get isNetwork(): boolean {
    return this.status === 0;
  }

  /** Optional `hint` the backend attaches to SSH failures. */
  get hint(): string | undefined {
    const d = this.details as { hint?: unknown } | undefined;
    return d && typeof d.hint === 'string' ? d.hint : undefined;
  }
}

export interface FieldIssue {
  field: string;
  message: string;
}

/** Maps a 422 `validation_error` to per-field messages (loc: ["body","config",<field>]). */
export function fieldIssues(err: unknown): FieldIssue[] {
  if (!(err instanceof ApiError) || !Array.isArray(err.details)) return [];
  const out: FieldIssue[] = [];
  for (const raw of err.details) {
    const d = raw as { loc?: unknown[]; msg?: string };
    if (!Array.isArray(d.loc) || typeof d.msg !== 'string') continue;
    const loc = d.loc.filter((p) => p !== 'body').map(String);
    const field = loc[0] === 'config' ? (loc[1] ?? 'config') : (loc[0] ?? 'request');
    out.push({ field, message: d.msg.replace(/^Value error, /, '') });
  }
  return out;
}

export function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(apiUrl(path), {
      ...init,
      headers: { Accept: 'application/json', ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...init?.headers },
    });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    throw new ApiError(0, 'network_error', 'The PulseBudget backend could not be reached.', {
      hint: 'Start it with scripts\\start-backend.ps1 (default http://127.0.0.1:8000).',
    });
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let body: unknown = undefined;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = undefined;
    }
  }
  if (!res.ok) {
    const env = (body as { error?: { code?: string; message?: string; details?: unknown } } | undefined)?.error;
    throw new ApiError(
      res.status,
      env?.code ?? `http_${res.status}`,
      env?.message ?? `Request failed with HTTP ${res.status}`,
      env?.details,
    );
  }
  if (body === undefined) {
    throw new ApiError(res.status, 'invalid_response', 'The backend returned an unreadable response.');
  }
  return body as T;
}

const json = (data: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(data) });

export interface ListParams {
  status?: ExperimentStatus;
  scenario_id?: string;
  limit?: number;
  offset?: number;
}

export const api = {
  health: (signal?: AbortSignal) => request<HealthResponse>('/api/health', { signal }),
  qnxStatus: (signal?: AbortSignal) => request<QnxStatus>('/api/qnx/status', { signal }),
  qnxInfo: (signal?: AbortSignal) => request<QnxInfo>('/api/qnx/info', { signal }),
  deploy: (force = false) => request<DeployResult>(`/api/qnx/deploy?force=${force}`, { method: 'POST' }),

  listExperiments: (params: ListParams = {}, signal?: AbortSignal) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') q.set(k, String(v));
    const qs = q.toString();
    return request<ItemList<ExperimentRecord>>(`/api/tests${qs ? `?${qs}` : ''}`, { signal });
  },
  getExperiment: (id: string, signal?: AbortSignal) =>
    request<ExperimentRecord>(`/api/tests/${encodeURIComponent(id)}`, { signal }),
  createExperiment: (body: ExperimentCreate) => request<ExperimentRecord>('/api/tests', json(body)),
  cancelExperiment: (id: string) =>
    request<ExperimentRecord>(`/api/tests/${encodeURIComponent(id)}/cancel`, { method: 'POST' }),
  metrics: (id: string, signal?: AbortSignal) =>
    request<MetricsResponse>(`/api/tests/${encodeURIComponent(id)}/metrics`, { signal }),
  advisor: (id: string, signal?: AbortSignal) =>
    request<AdvisorReport>(`/api/tests/${encodeURIComponent(id)}/advisor`, { signal }),
  replay: (id: string, signal?: AbortSignal) =>
    request<ReplayResponse>(`/api/tests/${encodeURIComponent(id)}/replay`, { signal }),
  /** 204 on success; 409 `experiment_active` while the run is active. */
  deleteExperiment: (id: string) => request<void>(`/api/tests/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  compare: (body: CompareRequest, signal?: AbortSignal) => request<ComparisonReport>('/api/compare', { ...json(body), signal }),

  scenarios: (signal?: AbortSignal) => request<ItemList<Scenario>>('/api/scenarios', { signal }),
  scenario: (id: string, signal?: AbortSignal) =>
    request<Scenario>(`/api/scenarios/${encodeURIComponent(id)}`, { signal }),

  eventsUrl: (id: string) => apiUrl(`/api/tests/${encodeURIComponent(id)}/events`),
  reportUrl: (id: string, format: ReportFormat, opts: { table?: ReportTable; download?: boolean } = {}) => {
    const q = new URLSearchParams({ format });
    if (opts.table) q.set('table', opts.table);
    if (opts.download) q.set('download', 'true');
    return apiUrl(`/api/reports/${encodeURIComponent(id)}?${q.toString()}`);
  },
};

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Unexpected error';
}
