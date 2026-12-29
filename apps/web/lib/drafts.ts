"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { Upload } from "./api";

/** Eine angefangene Nachricht. `uploading` zählt die Dateien, die noch hochladen. */
type Draft = { text: string; files: Upload[]; uploading: number };

const EMPTY: Draft = { text: "", files: [], uploading: 0 };

// Liegt außerhalb der Eingabefelder, denn beim Wechsel des Tabs verschwindet das Feld. Eine Datei, die
// noch hochlädt, kommt so trotzdem in der richtigen Nachricht an.
const drafts = new Map<string, Draft>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Die angefangene Nachricht zu `key`. Sie bleibt erhalten, bis die Seite neu lädt. */
export function useDraft(key: string) {
  const draft = useSyncExternalStore(
    subscribe,
    () => drafts.get(key) ?? EMPTY,
    () => EMPTY,
  );
  const change = useCallback(
    (patch: (draft: Draft) => Partial<Draft>) => {
      const current = drafts.get(key) ?? EMPTY;
      drafts.set(key, { ...current, ...patch(current) });
      listeners.forEach((listener) => listener());
    },
    [key],
  );
  // Nimmt wie ein gewöhnliches setState einen Text oder eine Funktion, das Diktat braucht beides.
  const setText = useCallback(
    (next: string | ((text: string) => string)) =>
      change(({ text }) => ({ text: typeof next === "function" ? next(text) : next })),
    [change],
  );
  return { draft, change, setText };
}
