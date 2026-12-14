import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MetricsResponse } from '../api/types';
import { healthFixture, installEventSource, installFetch, qnxFixture, recordFixture, renderApp } from '../test/helpers';

const QNX_ID = '1'.repeat(32);
const PARTIAL_ID = '2'.repeat(32);
const SYN_ID = '3'.repeat(32);

const summary = { attempted: 2000, sent_ok: 2000, received: 2000, send_failed: 0, delivery_ratio: 1, send_rate: 1000, latency_p50_us: 18.5, latency_p99_us: 154.5, deadline_violations: 3 };
const completed = recordFixture({ id: QNX_ID, name: 'Baseline 1k', status: 'completed', has_result: true, engine_status: 'completed', summary, created_at: '2026-12-13T10:00:00Z', finished_at: '2026-12-13T10:00:03Z' });
const partial = recordFixture({ id: PARTIAL_ID, name: 'Cancelled 2k', status: 'cancelled', has_result: true, summary: { ...summary, latency_p99_us: 129 }, created_at: '2026-12-13T11:00:00Z' });
const synthetic = recordFixture({ id: SYN_ID, name: 'Synthetic run', status: 'completed', has_result: true, execution_mode: 'synthetic_preview', data_source: 'synthetic', summary, created_at: '2026-12-13T09:00:00Z' });

const metricsFixture = (over: Partial<MetricsResponse> = {}): MetricsResponse => ({
  experiment_id: QNX_ID,
  status: 'completed',
  data_source: 'qnx_native_engine',
  engine_status: 'completed',
  measured: {
    attempted: 2000, sent_ok: 2000, send_failed: 0, received: 2000, not_observed_before_drain_timeout: 0, duplicates: 0, unknown_sequence: 0,
    send_errors: [], receive_errors: [], target_average_rate: 1000, attempt_rate: 1000, send_rate: 1000, receive_rate: 1000,
    latency_us: { count: 2000, min: 4.1, max: 3932.8, mean: 25.9, stddev: 90, p50: 18.5, p90: 39.2, p95: 60.2, p99: 154.5, p999: 606.3 },
    deadline_threshold_us: 1000, deadline_violations: 3, peak_outstanding_observed: 4, pulse_cap_reached: false,
  },
  derived: { delivery_ratio: 1, send_failure_rate: 0, eagain_rate: 0, send_rate_vs_target: 1, deadline_violation_ratio: 0.0015, tail_ratio_p99_p50: 8.4, latency_trend_ratio: null, outstanding_trend: null },
  estimates: { receiver_utilization_estimate: null, receiver_capacity_estimate_pps: null, notes: ['Estimates are computed from configuration, not measured.'] },
  intervals: [],
  histogram: { unit: 'ns', upper_bounds_ns: [8000, 16000, 32000], counts: [10, 20, 5] },
  environment: { sysname: 'QNX' },
  warnings: [],
  limitations: ['Measurements were taken inside the QNX guest; under QEMU (or any hypervisor) they reflect host scheduling.'],
  ...over,
});

const advisorFixture = { experiment_id: QNX_ID, data_source: 'qnx_native_engine', generated_at: '2026-12-13T10:00:04Z', advisor_version: '1', recommendations: [], operating_range: null, disclaimer: 'Rule-based.' };

const base = {
  'GET /api/health': { body: healthFixture() },
  'GET /api/qnx/status': { body: qnxFixture() },
};

describe('Intelligence & Analytics', () => {
  beforeEach(() => installEventSource());

  it('shows an empty state instead of invented analytics when no run has results', async () => {
    installFetch({ ...base, 'GET /api/tests': { body: { items: [recordFixture({ status: 'failed' })], total: 1 } } });
    renderApp('/analytics');
    expect(await screen.findByText('No measured runs yet')).toBeInTheDocument();
  });

  it('renders measured KPIs, flags partial runs, and shows no deltas without a reference', async () => {
    installFetch({
      ...base,
      'GET /api/tests': { body: { items: [completed, partial, synthetic], total: 3 } },
      [`GET /api/tests/${PARTIAL_ID}/metrics`]: { body: metricsFixture({ experiment_id: PARTIAL_ID, status: 'cancelled' }) },
      [`GET /api/tests/${PARTIAL_ID}/advisor`]: { body: { ...advisorFixture, experiment_id: PARTIAL_ID } },
    });
    renderApp(`/analytics?id=${PARTIAL_ID}`);
    expect((await screen.findAllByText('Partial result')).length).toBeGreaterThan(1); // badge + notice
    const p99 = (await screen.findAllByText('P99 latency'))[0].closest('div.relative') as HTMLElement;
    expect(within(p99).getAllByText('155', { exact: false }).length).toBeGreaterThan(0);
    expect(screen.queryByText('vs ref')).not.toBeInTheDocument();
    // The hypervisor limitation reported by the backend is surfaced, not invented.
    expect(screen.getByText('Virtualised environment')).toBeInTheDocument();
  });

  it('never offers a synthetic run as a comparison candidate for a Real QNX baseline', async () => {
    installFetch({
      ...base,
      'GET /api/tests': { body: { items: [completed, partial, synthetic], total: 3 } },
      [`GET /api/tests/${QNX_ID}/metrics`]: { body: metricsFixture() },
      [`GET /api/tests/${QNX_ID}/advisor`]: { body: advisorFixture },
    });
    const user = userEvent.setup();
    renderApp(`/analytics?id=${QNX_ID}`);
    await screen.findAllByText('P99 latency');
    await user.click(screen.getAllByRole('button', { name: /^open$/i })[0]);
    const candidates = await screen.findByRole('list', { name: 'Candidate runs' });
    const synth = within(candidates).getByText('Synthetic run').closest('label') as HTMLElement;
    expect(within(synth).getByRole('checkbox')).toBeDisabled();
    const part = within(candidates).getByText('Cancelled 2k').closest('label') as HTMLElement;
    expect(within(part).getByRole('checkbox')).toBeEnabled();
  });

  it('marks a safety-stopped run as such and keeps active-window, overall and end-to-end figures apart', async () => {
    const STOP_ID = '5'.repeat(32);
    const stopped = recordFixture({
      id: STOP_ID, name: 'Overload 5k', status: 'safety_stopped', has_result: true, engine_status: 'completed',
      summary: { ...summary, attempted: 13259, sent_ok: 13259, received: 8084, delivery_ratio: 8084 / 13259, end_to_end_ratio: 8084 / 13259, stop_reason: 'max_outstanding_limit', overall_send_rate: null },
      created_at: '2026-12-13T12:00:00Z',
    });
    const m = metricsFixture();
    installFetch({
      ...base,
      'GET /api/tests': { body: { items: [completed, stopped], total: 2 } },
      [`GET /api/tests/${STOP_ID}/metrics`]: { body: metricsFixture({
        experiment_id: STOP_ID, status: 'safety_stopped',
        measured: { ...m.measured, attempted: 13259, sent_ok: 13259, received: 8084, not_observed_before_drain_timeout: 5175, send_rate: 9468, target_average_rate: 5000, safety_stop: 'max_outstanding_limit' },
        derived: { ...m.derived, delivery_ratio: 8084 / 13259, end_to_end_ratio: 8084 / 13259, overall_send_rate: null, stop_reason: 'max_outstanding_limit' },
      }) },
      [`GET /api/tests/${STOP_ID}/advisor`]: { body: { ...advisorFixture, experiment_id: STOP_ID } },
    });
    renderApp(`/analytics?id=${STOP_ID}`);
    expect(await screen.findByText('Safety stop: not a normal completion')).toBeInTheDocument();
    expect(screen.getAllByText('Safety stop').length).toBeGreaterThan(0); // status badge, never "Completed"
    expect(screen.getByText(/outstanding-pulse limit reached/)).toBeInTheDocument();
    expect(await screen.findByText('overall n/a · ended early')).toBeInTheDocument();
    expect(screen.getByText('Send rate · active')).toBeInTheDocument();
    expect(screen.getByText('end-to-end 60.97% of attempted')).toBeInTheDocument();
  });
});

describe('Experiment Vault', () => {
  beforeEach(() => installEventSource());

  it('counts statuses, filters with removable chips, and blocks mixed-source comparisons', async () => {
    installFetch({ ...base, 'GET /api/tests': { body: { items: [completed, partial, synthetic], total: 3 } } });
    const user = userEvent.setup();
    renderApp('/vault');
    const cancelledTile = (await screen.findByText('Cancelled', { selector: 'p' })).closest('div.relative') as HTMLElement;
    await waitFor(() => expect(within(cancelledTile).getAllByText('1').length).toBeGreaterThan(0));

    await user.click(screen.getByRole('combobox', { name: /status/i }));
    await user.click(await screen.findByRole('option', { name: 'Cancelled' }));
    expect(screen.getByText('1 of 3 shown')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /remove filter cancelled/i }));
    expect(screen.getByText('3 of 3 shown')).toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: 'Select Baseline 1k' }));
    await user.click(screen.getByRole('checkbox', { name: 'Select Synthetic run' }));
    const bar = screen.getByRole('region', { name: 'Selection actions' });
    expect(within(bar).getByText(/cannot be compared/i)).toBeInTheDocument();
    expect(within(bar).getByRole('button', { name: /compare/i })).toBeDisabled();
  });

  it('flags rejected sends next to a 100% delivery ratio instead of hiding them', async () => {
    // Real QNX private-pool exhaustion: 5,949 of 10,000 sends failed with EAGAIN, yet every accepted pulse
    // arrived, so delivery (received / sent OK) is 100%. The row must not look like a clean run.
    const exhausted = recordFixture({
      id: '4'.repeat(32), name: 'Pool exhausted', status: 'completed', has_result: true, engine_status: 'completed',
      summary: { ...summary, attempted: 10000, sent_ok: 4051, received: 4051, send_failed: 5949, delivery_ratio: 1 },
      created_at: '2026-12-13T12:00:00Z',
    });
    installFetch({ ...base, 'GET /api/tests': { body: { items: [exhausted, completed], total: 2 } } });
    renderApp('/vault');
    const row = (await screen.findByRole('button', { name: /Pool exhausted/ })).closest('tr') as HTMLElement;
    expect(within(row).getByText('100.00%')).toBeInTheDocument();
    expect(within(row).getByText('5,949 send failed')).toBeInTheDocument();
    const clean = screen.getByRole('button', { name: /Baseline 1k/ }).closest('tr') as HTMLElement;
    expect(within(clean).queryByText(/send failed/)).not.toBeInTheDocument();
  });

  it('lists a safety-stopped run under its own status and shows end-to-end success beside delivery', async () => {
    const stopped = recordFixture({
      id: '6'.repeat(32), name: 'Overload 5k', status: 'safety_stopped', has_result: true, engine_status: 'completed',
      summary: { ...summary, attempted: 13259, sent_ok: 13259, received: 8084, delivery_ratio: 8084 / 13259, stop_reason: 'max_outstanding_limit', overall_send_rate: null, target_average_rate: 5000, send_rate: 9468 },
      created_at: '2026-12-13T12:00:00Z',
    });
    const exhausted = recordFixture({
      id: '4'.repeat(32), name: 'Pool exhausted', status: 'completed', has_result: true, engine_status: 'completed',
      summary: { ...summary, attempted: 10000, sent_ok: 4051, received: 4051, send_failed: 5949, delivery_ratio: 1, end_to_end_ratio: 0.4051 },
      created_at: '2026-12-13T11:30:00Z',
    });
    installFetch({ ...base, 'GET /api/tests': { body: { items: [stopped, exhausted, completed], total: 3 } }, [`GET /api/tests/${'6'.repeat(32)}/advisor`]: { body: advisorFixture } });
    const user = userEvent.setup();
    renderApp('/vault');
    const row = (await screen.findByRole('button', { name: /Overload 5k/ })).closest('tr') as HTMLElement;
    expect(within(row).getByText('Safety stop')).toBeInTheDocument();
    expect(within(row).queryByText('Completed')).not.toBeInTheDocument();
    const tile = screen.getByText('Safety stop', { selector: 'p' }).closest('div.relative') as HTMLElement;
    await waitFor(() => expect(within(tile).getAllByText('1').length).toBeGreaterThan(0));
    const ex = screen.getByRole('button', { name: /Pool exhausted/ }).closest('tr') as HTMLElement;
    expect(within(ex).getByText('100.00%')).toBeInTheDocument();
    expect(within(ex).getByText('40.51% end-to-end')).toBeInTheDocument();

    await user.click(screen.getByRole('combobox', { name: /status/i }));
    await user.click(await screen.findByRole('option', { name: 'Safety stop' }));
    expect(screen.getByText('1 of 3 shown')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Overload 5k/ }));
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByText('Safety stop: not a normal completion')).toBeInTheDocument();
    expect(within(drawer).getByText('n/a · ended early')).toBeInTheDocument();
    // No send failures here, so delivered-of-accepted and end-to-end (computed from the record's counts) agree.
    expect(within(drawer).getAllByText('60.97%')).toHaveLength(2);
  });

  it('asks before deleting and reports a 409 for an active experiment', async () => {
    const api = installFetch({
      ...base,
      'GET /api/tests': { body: { items: [completed], total: 1 } },
      [`GET /api/tests/${QNX_ID}/advisor`]: { body: advisorFixture },
      [`DELETE /api/tests/${QNX_ID}`]: { status: 409, body: { error: { code: 'experiment_active', message: 'experiment is active' } } },
    });
    const user = userEvent.setup();
    renderApp('/vault');
    await user.click(await screen.findByRole('button', { name: /baseline 1k/i }));
    const drawer = await screen.findByRole('dialog');
    await user.click(within(drawer).getByRole('button', { name: /^delete$/i }));
    const confirm = await screen.findByRole('alertdialog', { name: /delete this experiment/i });
    expect(api.calls.some((c) => c.method === 'DELETE')).toBe(false);
    await user.click(within(confirm).getByRole('button', { name: /delete experiment/i }));
    expect(await within(confirm).findByText(/still active and cannot be deleted/i)).toBeInTheDocument();
  });

  it('closes only the Export menu on Escape, keeping the drawer open', async () => {
    installFetch({
      ...base,
      'GET /api/tests': { body: { items: [completed], total: 1 } },
      [`GET /api/tests/${QNX_ID}/advisor`]: { body: advisorFixture },
    });
    const user = userEvent.setup();
    renderApp('/vault');
    await user.click(await screen.findByRole('button', { name: /baseline 1k/i }));
    const drawer = await screen.findByRole('dialog');
    const exportButton = within(drawer).getByRole('button', { name: /reports/i });
    await user.click(exportButton);
    expect(await within(drawer).findByRole('menu')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(within(drawer).queryByRole('menu')).not.toBeInTheDocument());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(exportButton).toHaveFocus();

    // A second Escape, with the menu closed, closes the drawer as before.
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
