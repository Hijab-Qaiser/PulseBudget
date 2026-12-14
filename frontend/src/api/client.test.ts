import { describe, expect, it, vi } from 'vitest';
import { api, ApiError, fieldIssues } from './client';
import { installFetch } from '../test/helpers';

describe('api client error handling', () => {
  it('converts the backend error envelope into an ApiError', async () => {
    installFetch({
      'POST /api/tests': {
        status: 409,
        body: { error: { code: 'experiment_active', message: 'another experiment is already queued or running', details: { active_experiment_id: 'b'.repeat(32) } } },
      },
    });
    const err = await api.createExperiment({ name: 'x', execution_mode: 'qnx' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    const e = err as ApiError;
    expect(e.status).toBe(409);
    expect(e.code).toBe('experiment_active');
    expect((e.details as { active_experiment_id: string }).active_experiment_id).toHaveLength(32);
  });

  it('reports an unreachable backend as a network error with a hint', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const err = (await api.health().catch((e: unknown) => e)) as ApiError;
    expect(err.isNetwork).toBe(true);
    expect(err.code).toBe('network_error');
    expect(err.hint).toMatch(/start-backend/);
  });

  it('falls back to the HTTP status when the body is not an envelope', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>bad gateway</html>', { status: 502 })));
    const err = (await api.qnxInfo().catch((e: unknown) => e)) as ApiError;
    expect(err.status).toBe(502);
    expect(err.code).toBe('http_502');
  });

  it('exposes SSH hints from error details', () => {
    const e = new ApiError(502, 'host_key_not_verified', 'host key not verified', { hint: 'run trust-host-key.ps1' });
    expect(e.hint).toBe('run trust-host-key.ps1');
  });

  it('maps 422 validation details to configuration fields', () => {
    const e = new ApiError(422, 'validation_error', 'request validation failed', [
      { loc: ['body', 'config', 'rate'], msg: 'Input should be less than or equal to 200000', type: 'less_than_equal' },
      { loc: ['body', 'config'], msg: 'Value error, ramp_start_rate is required when pattern is \'ramp\'', type: 'value_error' },
      { loc: ['body', 'name'], msg: 'String should have at least 1 character', type: 'string_too_short' },
    ]);
    expect(fieldIssues(e)).toEqual([
      { field: 'rate', message: 'Input should be less than or equal to 200000' },
      { field: 'config', message: "ramp_start_rate is required when pattern is 'ramp'" },
      { field: 'name', message: 'String should have at least 1 character' },
    ]);
    expect(fieldIssues(new Error('x'))).toEqual([]);
  });

  it('builds report and event URLs with encoded ids', () => {
    expect(api.reportUrl('abc', 'csv', { table: 'intervals', download: true })).toBe('/api/reports/abc?format=csv&table=intervals&download=true');
    expect(api.eventsUrl('a/b')).toBe('/api/tests/a%2Fb/events');
  });
});
