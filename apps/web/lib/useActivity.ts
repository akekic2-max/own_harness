"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { api } from "./api";

const POLL_MS = 1_500;

/** IDs der Bots, die gerade arbeiten. Als Context, weil Figuren tief in vielen Ansichten stecken. */
export const WorkingAgents = createContext<ReadonlySet<string>>(new Set());

export const useIsWorking = (agentId: string) => useContext(WorkingAgents).has(agentId);

/**
 * Fragt den Server regelmäßig, welche Bots arbeiten. Nur er kennt auch die täglichen Läufe.
 *
 * `refreshKey` fragt sofort nach, wenn er sich ändert, etwa am Ende einer Antwort.
 */
export function useActivity(refreshKey: string): ReadonlySet<string> {
  const [working, setWorking] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    let current = true;
    const load = async () => {
      // Im Hintergrund sieht niemand die Gesichter.
      if (document.hidden) return;
      // Ist der Server nicht erreichbar, weiß man es nicht: Dann ruhen alle.
      const ids = await api.workingAgents().catch(() => []);
      if (!current) return;
      setWorking((known) =>
        known.size === ids.length && ids.every((id) => known.has(id)) ? known : new Set(ids),
      );
    };
    void load();
    const timer = setInterval(() => void load(), POLL_MS);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [refreshKey]);

  return working;
}
