// Turns recorded/stream events into human-readable log lines. Text comes from
// the backend; only the framing (level, wording of state changes) is added here.

import type { StreamEvent } from '../api/types';

export type LogLevel = 'info' | 'success' | 'warn' | 'error' | 'debug';

export interface LogLine {
  seq: number;
  time: string | null;
  level: LogLevel;
  source: string;
  text: string;
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

export function eventToLog(ev: StreamEvent): LogLine | null {
  const d = (ev.data ?? {}) as Record<string, unknown>;
  const base = { seq: ev.seq, time: ev.time };
  switch (ev.type) {
    case 'log': {
      const msg = str(d.message) ?? 'log';
      const extra = str(d.command) ? `\n$ ${String(d.command)}` : '';
      const lower = msg.toLowerCase();
      const level: LogLevel = lower.includes('synthetic')
        ? 'warn'
        : lower.includes('fail') || lower.includes('sigkill')
          ? 'error'
          : lower.includes('cancel') || lower.includes('sigterm') || lower.includes('stopping')
            ? 'warn'
            : 'info';
      return { ...base, level, source: 'backend', text: msg + extra };
    }
    case 'state': {
      const s = str(d.status) ?? 'unknown';
      const level: LogLevel = s === 'completed' ? 'success' : s === 'failed' ? 'error' : s === 'cancelled' || s === 'safety_stopped' ? 'warn' : 'info';
      return { ...base, level, source: 'state', text: s === 'safety_stopped' ? 'experiment stopped by the engine safety mechanism (partial result)' : `experiment ${s}` };
    }
    case 'engine_started':
      return { ...base, level: 'info', source: 'engine', text: `engine started (pid ${d.pid ?? '?'}, version ${d.engine_version ?? 'unknown'})` };
    case 'engine_finished': {
      const s = str(d.status) ?? 'unknown';
      return { ...base, level: s === 'completed' ? 'success' : s === 'error' ? 'error' : 'warn', source: 'engine', text: `engine finished: ${s}` };
    }
    case 'engine_error': {
      const parts = [str(d.stage) && `stage ${d.stage}`, str(d.errno_name), str(d.message)].filter(Boolean);
      return { ...base, level: 'error', source: 'engine', text: `engine error${parts.length ? ': ' + parts.join(' · ') : ''}` };
    }
    case 'error': {
      const code = str(d.code);
      const hint = (d.details as { hint?: unknown } | undefined)?.hint;
      return {
        ...base,
        level: 'error',
        source: 'backend',
        text: `${code ? `[${code}] ` : ''}${str(d.message) ?? 'error'}${typeof hint === 'string' ? `\nhint: ${hint}` : ''}`,
      };
    }
    case 'result':
      return { ...base, level: 'success', source: 'result', text: 'result received and stored' };
    case 'end':
      return { ...base, level: 'debug', source: 'stream', text: 'event stream ended' };
    case 'progress':
      return null; // shown as charts and counters instead of log noise
    default:
      return null;
  }
}

export function logsToText(lines: LogLine[]): string {
  return lines.map((l) => `${l.time ?? ''} [${l.level.toUpperCase()}] ${l.source}: ${l.text}`).join('\n');
}
