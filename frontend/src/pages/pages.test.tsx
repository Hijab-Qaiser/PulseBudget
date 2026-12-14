import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  FakeEventSource, healthFixture, installEventSource, installFetch, qnxFixture, recordFixture, renderApp, scenarioFixture,
} from '../test/helpers';

const scenarios = { items: [scenarioFixture()], total: 1 };

describe('Experiment Lab', () => {
  beforeEach(() => installEventSource());

  it('disables Start and explains why when QNX is not configured, without falling back to synthetic', async () => {
    installFetch({
      'GET /api/health': { body: healthFixture({ qnx_configured: false }) },
      'GET /api/qnx/status': { body: qnxFixture({ configured: false, host: null, username: null, reachable: false, authenticated: false, host_key_verified: false, engine_deployed: false }) },
      'GET /api/scenarios': { body: scenarios },
    });
    renderApp('/lab');
    expect(await screen.findByText('QNX guest not configured')).toBeInTheDocument();
    const starts = screen.getAllByRole('button', { name: /start experiment/i });
    starts.forEach((b) => expect(b).toBeDisabled());
    expect(screen.getByText(/never falls back to synthetic data/i)).toBeInTheDocument();
    // Synthetic preview is disabled on the backend, so its option cannot be chosen.
    expect(screen.getByRole('radio', { name: /synthetic preview/i })).toBeDisabled();
  });

  it('shows inline validation and blocks Start for invalid values', async () => {
    installFetch({
      'GET /api/health': { body: healthFixture() },
      'GET /api/qnx/status': { body: qnxFixture() },
      'GET /api/scenarios': { body: scenarios },
    });
    const user = userEvent.setup();
    renderApp('/lab');
    await screen.findAllByText('QNX connected');
    const rate = screen.getByRole('spinbutton', { name: 'Pulse rate' });
    await user.clear(rate);
    await user.type(rate, '0');
    expect(await screen.findByText(/must be between 1 and 200,000/i)).toBeInTheDocument();
    screen.getAllByRole('button', { name: /start experiment/i }).forEach((b) => expect(b).toBeDisabled());
  });

  it('stops streaming a run that does not exist instead of retrying its event stream', async () => {
    const id = 'f'.repeat(32);
    installFetch({
      'GET /api/health': { body: healthFixture() },
      'GET /api/qnx/status': { body: qnxFixture() },
      'GET /api/scenarios': { body: scenarios },
      // No fixture for GET /api/tests/{id}: the helper answers 404 not_found.
    });
    renderApp(`/lab?run=${id}`);
    expect(await screen.findByText('Could not load this experiment')).toBeInTheDocument();
    const streams = () => FakeEventSource.instances.filter((e) => e.url.endsWith(`/${id}/events`));
    await waitFor(() => streams().forEach((e) => expect(e.readyState).toBe(FakeEventSource.CLOSED)));
    // Nothing reconnects afterwards: a failure on the closed stream must not schedule a retry.
    const count = streams().length;
    act(() => streams().forEach((e) => e.fail(true)));
    await new Promise((r) => setTimeout(r, 1200));
    expect(streams()).toHaveLength(count);
  });

  it('labels a stored safety-stopped run as such even when its recorded events said completed', async () => {
    const id = 'e'.repeat(32);
    installFetch({
      'GET /api/health': { body: healthFixture() },
      'GET /api/qnx/status': { body: qnxFixture() },
      'GET /api/scenarios': { body: scenarios },
      [`GET /api/tests/${id}`]: { body: recordFixture({ id, status: 'safety_stopped', has_result: true, engine_status: 'completed' }) },
    });
    renderApp(`/lab?run=${id}`);
    const es = await waitFor(() => {
      const e = FakeEventSource.instances.find((x) => x.url.endsWith(`/${id}/events`));
      if (!e) throw new Error('no stream yet');
      return e;
    });
    act(() => es.emit(1, 'state', { status: 'completed' })); // as recorded by an earlier backend version
    expect(await screen.findByText('SAFETY STOP · PARTIAL RESULT')).toBeInTheDocument();
    expect(screen.queryByText('MEASUREMENT COMPLETE')).not.toBeInTheDocument();
  });

  it('sends exactly one request on a double click, streams progress, and cancels after confirmation', async () => {
    const id = 'c'.repeat(32);
    const api = installFetch({
      'GET /api/health': { body: healthFixture() },
      'GET /api/qnx/status': { body: qnxFixture() },
      'GET /api/scenarios': { body: scenarios },
      'POST /api/tests': { status: 201, body: recordFixture({ id }) },
      [`GET /api/tests/${id}`]: { body: recordFixture({ id, status: 'running' }) },
      [`POST /api/tests/${id}/cancel`]: { status: 202, body: recordFixture({ id, status: 'running' }) },
    });
    const user = userEvent.setup();
    renderApp('/lab');
    await screen.findAllByText('QNX connected');
    const starts = screen.getAllByRole('button', { name: /start experiment/i });
    expect(starts).toHaveLength(1); // one primary Start action
    const start = starts[0];
    await waitFor(() => expect(start).toBeEnabled());
    await user.dblClick(start);
    await waitFor(() => expect(api.calls.filter((c) => c.method === 'POST' && c.path === '/api/tests')).toHaveLength(1));
    const post = api.calls.find((c) => c.method === 'POST' && c.path === '/api/tests')!;
    expect(post.body).toMatchObject({ execution_mode: 'qnx', config: { pattern: 'constant', rate: 1000 } });

    await waitFor(() => expect(FakeEventSource.instances.some((e) => e.url.endsWith(`/${id}/events`))).toBe(true));
    const es = FakeEventSource.latest();
    act(() => {
      es.open();
      es.emit(1, 'state', { status: 'queued' });
      es.emit(2, 'state', { status: 'running' });
      es.emit(3, 'progress', { elapsed_ms: 1000, attempted: 1000, sent_ok: 1000, send_failed: 0, received: 998, outstanding: 2, phase: 'sending' });
    });
    expect(await screen.findByRole('progressbar', { name: 'Experiment progress' })).toHaveAttribute('aria-valuenow', '50');
    expect(screen.getByText('Live stream')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^cancel$/i }));
    const dialog = await screen.findByRole('alertdialog', { name: /cancel this experiment/i });
    await user.click(within(dialog).getByRole('button', { name: /cancel experiment/i }));
    await waitFor(() => expect(api.calls.some((c) => c.method === 'POST' && c.path === `/api/tests/${id}/cancel`)).toBe(true));
  });

  it('keeps the event stream open while navigating away and re-opens the run on return', async () => {
    const id = 'e'.repeat(32);
    const api = installFetch({
      'GET /api/health': { body: healthFixture() },
      'GET /api/qnx/status': { body: qnxFixture() },
      'GET /api/scenarios': { body: scenarios },
      'GET /api/tests': { body: { items: [recordFixture({ id, status: 'running' })], total: 1 } },
      'POST /api/tests': { status: 201, body: recordFixture({ id }) },
      [`GET /api/tests/${id}`]: { body: recordFixture({ id, status: 'running' }) },
    });
    const user = userEvent.setup();
    renderApp('/lab');
    await screen.findAllByText('QNX connected');
    const start = screen.getByRole('button', { name: /start experiment/i });
    await waitFor(() => expect(start).toBeEnabled());
    await user.click(start);
    await waitFor(() => expect(FakeEventSource.instances.some((e) => e.url.endsWith(`/${id}/events`))).toBe(true));
    const es = FakeEventSource.latest();
    act(() => {
      es.open();
      es.emit(1, 'state', { status: 'running' });
      es.emit(2, 'progress', { elapsed_ms: 500, attempted: 500, sent_ok: 500, send_failed: 0, received: 500, outstanding: 0, phase: 'sending' });
    });

    await user.click(screen.getByRole('link', { name: /command centre/i }));
    expect(await screen.findByRole('heading', { name: 'Command Centre' })).toBeInTheDocument();
    // Still streaming while another screen is shown: no new connection, none closed.
    act(() => es.emit(3, 'progress', { elapsed_ms: 1000, attempted: 1000, sent_ok: 1000, send_failed: 0, received: 1000, outstanding: 0, phase: 'sending' }));
    expect(es.readyState).toBe(FakeEventSource.OPEN);
    const connections = FakeEventSource.instances.filter((e) => e.url.endsWith(`/${id}/events`)).length;

    await user.click(screen.getByRole('link', { name: /experiment lab/i }));
    // The Lab re-opens the same run with progress received while away.
    expect(await screen.findByRole('progressbar', { name: 'Experiment progress' })).toHaveAttribute('aria-valuenow', '50');
    expect(FakeEventSource.instances.filter((e) => e.url.endsWith(`/${id}/events`))).toHaveLength(connections);
    expect(api.calls.filter((c) => c.method === 'POST' && c.path === '/api/tests')).toHaveLength(1);
  });

  it('offers to open the active experiment when the backend answers 409', async () => {
    installFetch({
      'GET /api/health': { body: healthFixture() },
      'GET /api/qnx/status': { body: qnxFixture() },
      'GET /api/scenarios': { body: scenarios },
      'POST /api/tests': { status: 409, body: { error: { code: 'experiment_active', message: 'another experiment is already queued or running', details: { active_experiment_id: 'd'.repeat(32) } } } },
    });
    const user = userEvent.setup();
    renderApp('/lab');
    await screen.findAllByText('QNX connected');
    const start = screen.getAllByRole('button', { name: /start experiment/i })[0];
    await waitFor(() => expect(start).toBeEnabled());
    await user.click(start);
    expect(await screen.findByText('Experiment not started')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /open the active experiment/i })).toBeInTheDocument();
  });
});

describe('Command Centre', () => {
  beforeEach(() => installEventSource());

  it('shows a disconnected state and em dashes when there is no data', async () => {
    installFetch({
      'GET /api/health': { body: healthFixture() },
      'GET /api/qnx/status': { body: qnxFixture({ reachable: false, authenticated: false, host_key_verified: false, engine_deployed: false, diagnostics: [{ level: 'error', code: 'connection_refused', message: 'connection refused', hint: 'Is the VM running?' }] }) },
      'GET /api/tests': { body: { items: [], total: 0 } },
    });
    renderApp('/');
    expect((await screen.findAllByText('QNX disconnected')).length).toBeGreaterThan(0);
    expect(await screen.findByText('connection refused')).toBeInTheDocument();
    expect(screen.getByText('Is the VM running?')).toBeInTheDocument();
    expect(await screen.findByText('No experiments yet')).toBeInTheDocument();
    const p99 = screen.getAllByText('P99 latency')[0].closest('div.relative') as HTMLElement; // KPI tile (legend comes later)
    expect(within(p99).getByText('—')).toBeInTheDocument();
    // Deploy requires a verified connection.
    expect(screen.getByRole('button', { name: /deploy engine/i })).toBeDisabled();
  });

  it('reports the backend as offline instead of inventing status', async () => {
    installFetch({});
    const { fn } = installFetch({});
    fn.mockImplementation(async () => { throw new TypeError('Failed to fetch'); });
    renderApp('/');
    expect(await screen.findByText('Backend unreachable.')).toBeInTheDocument();
    expect(screen.getAllByText('Backend offline').length).toBeGreaterThan(0);
  });

  it('labels synthetic runs and keeps them out of the Real QNX metrics', async () => {
    const synthetic = recordFixture({
      id: 'e'.repeat(32),
      name: 'Synthetic fixture',
      status: 'completed',
      execution_mode: 'synthetic_preview',
      data_source: 'synthetic',
      has_result: true,
      summary: { attempted: 100, sent_ok: 100, received: 100, send_failed: 7, delivery_ratio: 1, send_rate: 100, latency_p50_us: 10, latency_p99_us: 20, deadline_violations: 3 },
    });
    installFetch({
      'GET /api/health': { body: healthFixture() },
      'GET /api/qnx/status': { body: qnxFixture() },
      'GET /api/tests': { body: { items: [synthetic], total: 1 } },
    });
    const user = userEvent.setup();
    renderApp('/');
    const row = (await screen.findByText('Synthetic fixture')).closest('tr') as HTMLElement;
    expect(within(row).getByText('Synthetic')).toBeInTheDocument();

    // Default scope is Real QNX: the synthetic run contributes nothing.
    const failures = screen.getByText('Pulse send failures').closest('div.relative') as HTMLElement;
    expect(within(failures).getByText('—')).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: /synthetic/i }));
    expect(await screen.findByText(/simulated previews/i)).toBeInTheDocument();
    expect(within(screen.getByText('Pulse send failures').closest('div.relative') as HTMLElement).getAllByText('7').length).toBeGreaterThan(0);
  });
});
