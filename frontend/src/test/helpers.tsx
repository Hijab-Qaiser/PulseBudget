// Test doubles. Every payload here is a hand-written FIXTURE for exercising the
// UI; none of it is (or is presented as) a QNX measurement.

import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { SystemStatusProvider } from '../context/SystemStatus';
import { AppRoutes } from '../App';
import { DEFAULT_CONFIG } from '../lib/experimentConfig';
import type { ExperimentRecord, HealthResponse, QnxStatus, Scenario } from '../api/types';

export type RouteHandler = (init: RequestInit | undefined, url: URL) => { status?: number; body?: unknown } | undefined;

export interface FetchCall {
  method: string;
  path: string;
  body: unknown;
}

/** Installs a fetch stub routed by "METHOD /path". Unknown routes return 404 envelopes. */
export function installFetch(routes: Record<string, RouteHandler | { status?: number; body?: unknown }>) {
  const calls: FetchCall[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost');
    const method = (init?.method ?? 'GET').toUpperCase();
    const key = `${method} ${url.pathname}`;
    calls.push({ method, path: url.pathname + url.search, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const route = routes[key];
    const res = typeof route === 'function' ? route(init, url) : route;
    if (!res) {
      return new Response(JSON.stringify({ error: { code: 'not_found', message: `no fixture for ${key}` } }), { status: 404 });
    }
    return new Response(res.body === undefined ? null : JSON.stringify(res.body), {
      status: res.status ?? 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fn);
  return { calls, fn };
}

/** Minimal EventSource double; tests push named events through `emit`. */
export class FakeEventSource {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  static instances: FakeEventSource[] = [];
  readonly url: string;
  readyState = FakeEventSource.CONNECTING;
  onopen: ((e: Event) => void) | null = null;
  onerror: ((e: Event) => void) | null = null;
  private listeners = new Map<string, Set<(e: MessageEvent) => void>>();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }
  addEventListener(type: string, cb: (e: MessageEvent) => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(cb);
  }
  removeEventListener(type: string, cb: (e: MessageEvent) => void) {
    this.listeners.get(type)?.delete(cb);
  }
  close() {
    this.readyState = FakeEventSource.CLOSED;
  }
  open() {
    this.readyState = FakeEventSource.OPEN;
    this.onopen?.(new Event('open'));
  }
  emit(seq: number, type: string, data: Record<string, unknown> = {}) {
    const ev = new MessageEvent(type, { data: JSON.stringify({ seq, time: '2026-01-01T00:00:00Z', offset_ms: 0, type, data }) });
    this.listeners.get(type)?.forEach((cb) => cb(ev));
  }
  fail(closed: boolean) {
    this.readyState = closed ? FakeEventSource.CLOSED : FakeEventSource.CONNECTING;
    this.onerror?.(new Event('error'));
  }
  static latest(): FakeEventSource {
    return FakeEventSource.instances[FakeEventSource.instances.length - 1];
  }
}

export function installEventSource() {
  FakeEventSource.instances = [];
  vi.stubGlobal('EventSource', FakeEventSource);
}

// --- fixtures ------------------------------------------------------------------

export const healthFixture = (over: Partial<HealthResponse> = {}): HealthResponse => ({
  status: 'ok',
  app: 'PulseBudget',
  version: '1.0.0',
  time: '2026-01-01T00:00:00Z',
  data_dir_writable: true,
  qnx_configured: true,
  local_engine_built: true,
  synthetic_preview_enabled: false,
  active_experiment_id: null,
  ...over,
});

export const qnxFixture = (over: Partial<QnxStatus> = {}): QnxStatus => ({
  configured: true,
  host: '127.0.0.1',
  port: 2222,
  username: 'tester',
  reachable: true,
  authenticated: true,
  host_key_verified: true,
  engine_deployed: true,
  engine_version: '1.0.0',
  round_trip_ms: 12,
  uname: 'FIXTURE',
  checked_at: '2026-01-01T00:00:00Z',
  diagnostics: [],
  ...over,
});

export const recordFixture = (over: Partial<ExperimentRecord> = {}): ExperimentRecord => ({
  id: 'a'.repeat(32),
  name: 'Fixture run',
  description: null,
  scenario_id: null,
  status: 'queued',
  execution_mode: 'qnx',
  data_source: 'qnx_native_engine',
  config: { ...DEFAULT_CONFIG },
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  started_at: null,
  finished_at: null,
  error: null,
  warnings: [],
  environment: null,
  engine_version: null,
  engine_exit_code: null,
  engine_status: null,
  has_result: false,
  summary: null,
  remote: null,
  ...over,
});

export const scenarioFixture = (over: Partial<Scenario> = {}): Scenario => ({
  id: 'custom',
  name: 'Custom experiment',
  category: 'custom',
  description: 'Fixture scenario',
  workload_notes: 'Fixture notes',
  disclaimer: 'Illustrative workload only.',
  config: { ...DEFAULT_CONFIG },
  ...over,
});

export function renderApp(path: string) {
  return render(
    <SystemStatusProvider pollMs={60_000}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </SystemStatusProvider>,
  );
}
