import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { useExperimentStream, initialStreamState, type StreamState } from '../api/useExperimentStream';
import type { ExecutionMode, ExperimentConfig } from '../api/types';

/** The Lab form as last edited, kept while the user visits other screens. */
export interface LabDraft {
  scenarioId: string | null;
  baseConfig: ExperimentConfig;
  config: ExperimentConfig;
  name: string;
  mode: ExecutionMode;
}

interface LabSession {
  /** Experiment the session is following (survives navigation). */
  runId: string | null;
  /** Live SSE state for `runId`. The EventSource lives here, not in a page. */
  stream: StreamState;
  track: (id: string | null) => void;
  readDraft: () => LabDraft | null;
  saveDraft: (d: LabDraft) => void;
}

const fallback: LabSession = {
  runId: null,
  stream: initialStreamState,
  track: () => {},
  readDraft: () => null,
  saveDraft: () => {},
};

const Ctx = createContext<LabSession>(fallback);

/**
 * Mounted once in the app shell, above the animated page stage, so switching
 * screens never closes the experiment's event stream or loses the Lab draft.
 */
export function LabSessionProvider({ children }: { children: ReactNode }) {
  const [runId, setRunId] = useState<string | null>(null);
  const stream = useExperimentStream(runId);
  const draft = useRef<LabDraft | null>(null);
  const track = useCallback((id: string | null) => setRunId((cur) => (cur === id ? cur : id)), []);
  const readDraft = useCallback(() => draft.current, []);
  const saveDraft = useCallback((d: LabDraft) => { draft.current = d; }, []);
  const value = useMemo(() => ({ runId, stream, track, readDraft, saveDraft }), [runId, stream, track, readDraft, saveDraft]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useLabSession = () => useContext(Ctx);
