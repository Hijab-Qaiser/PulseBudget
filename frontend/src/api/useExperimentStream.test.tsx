import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useExperimentStream } from './useExperimentStream';
import { FakeEventSource, installEventSource } from '../test/helpers';

describe('useExperimentStream (SSE)', () => {
  beforeEach(() => installEventSource());
  afterEach(() => vi.useRealTimers());

  it('handles state, log, progress, result and end events in order', () => {
    const { result } = renderHook(() => useExperimentStream('abc'));
    const es = FakeEventSource.latest();
    expect(es.url).toBe('/api/tests/abc/events');
    act(() => {
      es.open();
      es.emit(1, 'state', { status: 'queued' });
      es.emit(2, 'state', { status: 'running' });
      es.emit(3, 'log', { message: 'connecting' });
      es.emit(4, 'progress', { elapsed_ms: 500, attempted: 10, sent_ok: 10, send_failed: 0, received: 9, outstanding: 1, phase: 'sending' });
    });
    expect(result.current.connection).toBe('open');
    expect(result.current.status).toBe('running');
    expect(result.current.latestProgress?.received).toBe(9);
    expect(result.current.progress).toHaveLength(1);

    act(() => {
      es.emit(5, 'result', { attempted: 10, received: 10 });
      es.emit(6, 'state', { status: 'completed' });
      es.emit(7, 'end');
    });
    expect(result.current.result?.received).toBe(10);
    expect(result.current.status).toBe('completed');
    expect(result.current.connection).toBe('ended');
    expect(es.readyState).toBe(FakeEventSource.CLOSED);
  });

  it('drops replayed events with an already-seen seq', () => {
    const { result } = renderHook(() => useExperimentStream('abc'));
    const es = FakeEventSource.latest();
    act(() => {
      es.emit(1, 'progress', { elapsed_ms: 1, attempted: 1, sent_ok: 1, send_failed: 0, received: 1, outstanding: 0, phase: 'sending' });
      es.emit(1, 'progress', { elapsed_ms: 1, attempted: 1, sent_ok: 1, send_failed: 0, received: 1, outstanding: 0, phase: 'sending' });
      es.emit(2, 'progress', { elapsed_ms: 2, attempted: 2, sent_ok: 2, send_failed: 0, received: 2, outstanding: 0, phase: 'sending' });
    });
    expect(result.current.progress).toHaveLength(2);
    expect(result.current.events.map((e) => e.seq)).toEqual([1, 2]);
  });

  it('reconnects with backoff when the browser gives up, and dedupes the replay', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useExperimentStream('abc', { maxBackoffMs: 4000 }));
    const first = FakeEventSource.latest();
    act(() => {
      first.emit(1, 'state', { status: 'running' });
      first.fail(true);
    });
    expect(result.current.connection).toBe('reconnecting');
    act(() => { vi.advanceTimersByTime(1000); });
    const second = FakeEventSource.latest();
    expect(second).not.toBe(first);
    act(() => {
      second.open();
      second.emit(1, 'state', { status: 'running' }); // replay from the start
      second.emit(2, 'log', { message: 'after reconnect' });
    });
    expect(result.current.connection).toBe('open');
    expect(result.current.events).toHaveLength(2);
    expect(result.current.reconnects).toBe(1);
  });

  it('marks the stream lost after the retry budget is exhausted', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useExperimentStream('abc', { maxRetries: 1, maxBackoffMs: 10 }));
    act(() => { FakeEventSource.latest().fail(true); });
    act(() => { vi.advanceTimersByTime(20); });
    act(() => { FakeEventSource.latest().fail(true); });
    expect(result.current.connection).toBe('lost');
  });

  it('does not connect without an experiment id and closes on unmount', () => {
    const { rerender, unmount } = renderHook(({ id }) => useExperimentStream(id), { initialProps: { id: null as string | null } });
    expect(FakeEventSource.instances).toHaveLength(0);
    rerender({ id: 'xyz' });
    const es = FakeEventSource.latest();
    unmount();
    expect(es.readyState).toBe(FakeEventSource.CLOSED);
  });
});
