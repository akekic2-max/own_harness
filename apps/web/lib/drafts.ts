"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { Upload } from "./api";
import { rememberHere } from "./perPc";
import { loadTabs } from "./useTabs";

/** Eine angefangene Nachricht. `uploading` zählt die Dateien, die noch hochladen. */
type Draft = { text: string; files: Upload[]; uploading: number };

const KEY = "drafts";

/** Der Name einer Nachricht: Jeder Tab hat seine eigene, getrennt je Bot oder Gruppe. */
export const draftKeyOf = (tabKey: string, placeId: string) => `${tabKey}/${placeId}`;

const EMPTY: Draft = { text: "", files: [], uploading: 0 };

// Liegt außerhalb der Eingabefelder, denn beim Wechsel des Tabs verschwindet das Feld. Eine Datei, die
// noch hochlädt, kommt so trotzdem in der richtigen Nachricht an.
const drafts = load();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/**
 * Die Nachrichten vom letzten Mal. Nach einem Update startet die App von selbst neu, dabei soll nichts
 * Getipptes verloren gehen. Was zu einem geschlossenen Tab gehört, fällt weg.
 */
function load(): Map<string, Draft> {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "[]") as [string, Draft][];
    const open = loadTabs().tabs;
    return new Map(saved.filter(([key]) => open.some((tab) => key.startsWith(draftKeyOf(tab.key, "")))));
  } catch {
    // Auf dem Server gibt es keinen Speicher, und eine beschädigte Angabe zählt nicht.
    return new Map();
  }
}

/** Merkt sich alles Angefangene. Ein Upload, der noch läuft, überlebt einen Neustart nicht. */
function save() {
  const started = [...drafts].filter(([, { text, files }]) => text || files.length);
  rememberHere(KEY, JSON.stringify(started.map(([key, draft]) => [key, { ...draft, uploading: 0 }])));
}

/** Die angefangene Nachricht zu `key`. Sie bleibt auch nach einem Neustart der App erhalten. */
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
      save();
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
