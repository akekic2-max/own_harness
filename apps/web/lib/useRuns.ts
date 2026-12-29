"use client";

import { useCallback, useRef, useState } from "react";

/** Eine laufende Antwort: der Verlauf, während er wächst, und was der Bot gerade tut. */
type Run<M> = { messages: M[]; activity: string | null; controller: AbortController };

/**
 * Laufende Antworten, eine je Chat. So arbeitet ein Bot weiter, während man in einem anderen Tab ist,
 * und beim Zurückkehren steht da, was er inzwischen geschrieben hat.
 */
export function useRuns<M>() {
  const [runs, setRuns] = useState<Record<string, Run<M>>>({});
  // Antworten treffen zwischen zwei Bildern ein und brauchen immer den neuesten Stand.
  const latest = useRef(runs);

  const save = useCallback((next: Record<string, Run<M>>) => {
    latest.current = next;
    setRuns(next);
  }, []);

  const start = useCallback(
    (id: string, messages: M[]): AbortSignal => {
      const controller = new AbortController();
      save({ ...latest.current, [id]: { messages, activity: null, controller } });
      return controller.signal;
    },
    [save],
  );

  const change = useCallback(
    (id: string, patch: (run: Run<M>) => Partial<Run<M>>) => {
      const run = latest.current[id];
      if (run) save({ ...latest.current, [id]: { ...run, ...patch(run) } });
    },
    [save],
  );

  /** Beendet die Antwort und gibt den fertigen Verlauf zurück. */
  const finish = useCallback(
    (id: string): M[] => {
      const { [id]: run, ...others } = latest.current;
      save(others);
      return run?.messages ?? [];
    },
    [save],
  );

  const isRunning = useCallback((id: string) => id in latest.current, []);
  const stop = useCallback((id: string) => latest.current[id]?.controller.abort(), []);

  return { runs, start, change, finish, isRunning, stop };
}
