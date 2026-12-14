// Subscribes to GET /api/tests/{id}/events (Server-Sent Events).
//
// * Every backend event carries a monotonically increasing `seq`; events are
//   de-duplicated by seq so replays after a reconnect never double-count.
// * The browser's EventSource reconnects on its own (and sends Last-Event-ID).
//   If it gives up (readyState CLOSED) we reconnect with capped backoff; the
//   backend then replays from the start and duplicates are dropped.
// * The `end` event is always last: the stream is closed and not reopened.
// Nothing here fabricates data: state only changes when the backend says so.

import { useEffect, useReducer, useRef } from 'react';
import { api } from './client';
import {
  STREAM_EVENT_TYPES,
  type ErrorBody,
  type ExperimentStatus,
  type ExperimentSummaryMetrics,
  type ProgressData,
  type StreamEvent,
} from './types';

export type ConnectionState = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'lost' | 'ended';

export interface StreamState {
  connection: ConnectionState;
  lastSeq: number;
  status: ExperimentStatus | null;
  events: StreamEvent[];
  progress: ProgressData[];
  latestProgress: ProgressData | null;
  result: ExperimentSummaryMetrics | null;
  error: ErrorBody | null;
  engineStatus: string | null;
  enginePid: number | null;
  reconnects: number;
}

export const initialStreamState: StreamState = {
  connection: 'idle',
  lastSeq: 0,
  status: null,
  events: [],
  progress: [],
  latestProgress: null,
  result: null,
  error: null,
  engineStatus: null,
  enginePid: null,
  reconnects: 0,
};

/** Hard cap on retained events in the browser (the backend caps at 5000). */
const MAX_EVENTS = 5000;

type Action =
  | { kind: 'reset' }
  | { kind: 'connection'; value: ConnectionState }
  | { kind: 'event'; event: StreamEvent };

export function streamReducer(state: StreamState, action: Action): StreamState {
  switch (action.kind) {
    case 'reset':
      return { ...initialStreamState, connection: 'connecting' };
    case 'connection':
      if (state.connection === 'ended') return state;
      return {
        ...state,
        connection: action.value,
        reconnects: action.value === 'reconnecting' ? state.reconnects + 1 : state.reconnects,
      };
    case 'event': {
      const ev = action.event;
      if (ev.seq <= state.lastSeq) return state; // replayed duplicate
      const next: StreamState = {
        ...state,
        lastSeq: ev.seq,
        events: state.events.length >= MAX_EVENTS ? [...state.events.slice(1), ev] : [...state.events, ev],
      };
      const d = ev.data as Record<string, unknown>;
      switch (ev.type) {
        case 'state':
          next.status = d.status as ExperimentStatus;
          break;
        case 'progress': {
          const p = d as unknown as ProgressData;
          next.latestProgress = p;
          next.progress = [...state.progress, p];
          break;
        }
        case 'engine_started':
          next.enginePid = typeof d.pid === 'number' ? d.pid : null;
          break;
        case 'engine_finished':
          next.engineStatus = typeof d.status === 'string' ? d.status : null;
          break;
        case 'result':
          next.result = d as unknown as ExperimentSummaryMetrics;
          break;
        case 'error':
          next.error = d as unknown as ErrorBody;
          break;
        case 'end':
          next.connection = 'ended';
          break;
        default:
          break;
      }
      return next;
    }
  }
}

function parse(raw: MessageEvent): StreamEvent | null {
  try {
    const ev = JSON.parse(String(raw.data)) as StreamEvent;
    return typeof ev?.seq === 'number' && typeof ev?.type === 'string' ? ev : null;
  } catch {
    return null;
  }
}

export interface StreamOptions {
  /** Injected for tests; defaults to the browser EventSource. */
  eventSourceFactory?: (url: string) => EventSource;
  maxBackoffMs?: number;
  /** Manual reconnect attempts after the browser gives up (default 8). */
  maxRetries?: number;
}

export function useExperimentStream(experimentId: string | null, options: StreamOptions = {}): StreamState {
  const [state, dispatch] = useReducer(streamReducer, initialStreamState);
  const optsRef = useRef(options);

  useEffect(() => {
    optsRef.current = options;
  });

  useEffect(() => {
    if (!experimentId) return undefined;
    dispatch({ kind: 'reset' });
    let source: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let finished = false;
    const factory = optsRef.current.eventSourceFactory ?? ((url: string) => new EventSource(url));
    const maxBackoff = optsRef.current.maxBackoffMs ?? 15000;
    const maxRetries = optsRef.current.maxRetries ?? 8;

    const connect = () => {
      if (finished) return;
      const es = factory(api.eventsUrl(experimentId));
      source = es;
      es.onopen = () => {
        attempt = 0;
        dispatch({ kind: 'connection', value: 'open' });
      };
      const handle = (raw: MessageEvent) => {
        const ev = parse(raw);
        if (!ev) return;
        dispatch({ kind: 'event', event: ev });
        if (ev.type === 'end') {
          finished = true;
          es.close();
        }
      };
      for (const type of STREAM_EVENT_TYPES) es.addEventListener(type, handle as EventListener);
      es.onerror = () => {
        if (finished) return;
        if (es.readyState === EventSource.CLOSED) {
          // Browser gave up (e.g. backend restarted): reconnect with backoff.
          if (attempt >= maxRetries) {
            dispatch({ kind: 'connection', value: 'lost' });
            return;
          }
          dispatch({ kind: 'connection', value: 'reconnecting' });
          const delay = Math.min(maxBackoff, 1000 * 2 ** attempt);
          attempt += 1;
          retryTimer = setTimeout(connect, delay);
        } else {
          // CONNECTING: the browser is retrying by itself.
          dispatch({ kind: 'connection', value: 'reconnecting' });
        }
      };
    };

    connect();
    return () => {
      finished = true;
      if (retryTimer) clearTimeout(retryTimer);
      source?.close();
    };
  }, [experimentId]);

  return experimentId ? state : initialStreamState;
}
