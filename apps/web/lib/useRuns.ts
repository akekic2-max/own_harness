"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ConnectionLost } from "./api";

/** Eine laufende Antwort: der Verlauf, während er wächst, und was der Bot gerade tut. */
type Run<M> = { messages: M[]; activity: string | null; controller: AbortController };

/** Was sich zwischen einzelnen Chats und Gruppenchats unterscheidet. */
type Source<M> = {
  /** Der gespeicherte Verlauf. */
  stored: (id: string) => Promise<M[]>;
  /** Folgt der laufenden Antwort. `onOpen` läuft nur, wenn es eine gibt. */
  follow: (id: string, signal: AbortSignal, onOpen: () => Promise<void>) => Promise<void>;
  /** Der Verlauf, in den eine laufende Antwort von ihrem Anfang an geschrieben wird. */
  begin: (stored: M[]) => M[];
  /** Vermerkt im Verlauf, warum die Antwort nicht weitergeht. */
  fail: (id: string, messages: M[], reason: string) => M[];
  /** Zeigt den Verlauf. `ended` ist wahr, wenn gerade eine Antwort zu Ende ging. */
  show: (id: string, messages: M[], ended: boolean) => void;
};

/**
 * Laufende Antworten, eine je Chat. So arbeitet ein Bot weiter, während man in einem anderen Tab ist,
 * und beim Zurückkehren steht da, was er inzwischen geschrieben hat. Das gilt auch nach dem Neuladen und
 * wenn das Handy die Verbindung trennt, weil der Bildschirm ausgeht.
 */
export function useRuns<M>(source: Source<M>) {
  const [runs, setRuns] = useState<Record<string, Run<M>>>({});
  // Antworten treffen zwischen zwei Bildern ein und brauchen immer den neuesten Stand.
  const latest = useRef(runs);
  const current = useRef(source);
  current.current = source;
  // Chats, deren Antwort abriss und die auch danach nicht zu erreichen waren.
  const lost = useRef(new Set<string>());

  const save = useCallback((next: Record<string, Run<M>>) => {
    latest.current = next;
    setRuns(next);
  }, []);

  // Folgt hier schon jemand einer Antwort, endet das. Sonst stünde alles doppelt da.
  const start = useCallback(
    (id: string, messages: M[], controller: AbortController) => {
      latest.current[id]?.controller.abort();
      save({ ...latest.current, [id]: { messages, activity: null, controller } });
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

  /** Vergisst die Antwort, etwa weil es ihren Chat nicht mehr gibt. */
  const drop = useCallback(
    (id: string) => {
      const { [id]: run, ...others } = latest.current;
      run?.controller.abort();
      lost.current.delete(id);
      save(others);
    },
    [save],
  );

  /** Beendet die Antwort und zeigt ihren Verlauf. */
  const finish = useCallback(
    (id: string, messages: M[]) => {
      const ended = id in latest.current;
      drop(id);
      current.current.show(id, messages, ended);
    },
    [drop],
  );

  const fail = useCallback(
    (id: string, reason: string) =>
      finish(id, current.current.fail(id, latest.current[id]?.messages ?? [], reason)),
    [finish],
  );

  /** Zeigt den gespeicherten Verlauf. Antwortet noch ein Bot, geht es mit seiner Antwort weiter. */
  const open = useCallback(
    async (id: string): Promise<void> => {
      const controller = new AbortController();
      const previous = latest.current[id]?.controller;
      // Inzwischen kann hier eine andere Antwort begonnen haben. Die bleibt dann stehen.
      const replaced = () => {
        const now = latest.current[id]?.controller;
        return controller.signal.aborted || (now !== undefined && now !== previous && now !== controller);
      };
      const { stored, follow, begin } = current.current;
      try {
        // Der Verlauf kommt vor der Antwort. Andersherum könnte die Antwort inzwischen fertig und schon darin
        // gespeichert sein, und sie stünde kurz doppelt da.
        const before = await stored(id);
        await follow(id, controller.signal, async () => {
          // Sonst schriebe diese Verbindung zusätzlich in den Verlauf der anderen.
          if (replaced()) controller.abort();
          else start(id, begin(before), controller);
        });
      } catch (failure) {
        if (!replaced() && failure instanceof ConnectionLost) return open(id);
        // Alles andere zeigt sich gleich beim Laden oder steht schon im gespeicherten Verlauf.
      }
      if (replaced()) return;
      try {
        const messages = await stored(id);
        if (!replaced()) finish(id, messages);
      } catch (failure) {
        if (replaced()) return;
        if (!(id in latest.current)) throw failure;
        fail(id, (failure as Error).message);
        lost.current.add(id);
      }
    },
    [fail, finish, start],
  );

  /** Zeigt `messages` sofort und lässt die Antwort hineinschreiben, die `request` auslöst. */
  const ask = useCallback(
    async (id: string, messages: M[], request: (signal: AbortSignal) => Promise<void>) => {
      const controller = new AbortController();
      const { signal } = controller;
      start(id, messages, controller);
      try {
        await request(signal);
      } catch (failure) {
        if (signal.aborted) return;
        if (failure instanceof ConnectionLost) return open(id);
        return fail(id, (failure as Error).message);
      }
      const written = latest.current[id]?.messages ?? messages;
      const saved = await current.current.stored(id).catch(() => written);
      if (!signal.aborted) finish(id, saved);
    },
    [fail, finish, open, start],
  );

  // Ein Handy trennt die Verbindung im Hintergrund, manchmal ohne dass die App es merkt. Wer zurückkommt,
  // folgt deshalb allen Antworten neu.
  useEffect(() => {
    const resume = () => {
      if (document.visibilityState === "hidden") return;
      for (const id of new Set([...Object.keys(latest.current), ...lost.current])) {
        open(id).catch(() => {}); // Beim nächsten Zurückkommen gibt es einen neuen Versuch.
      }
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    return () => {
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
    };
  }, [open]);

  const isRunning = useCallback((id: string) => id in latest.current, []);

  return { runs, ask, open, change, isRunning, drop };
}
