"use client";

import { useCallback, useEffect, useState } from "react";
import { api, type TeamWorkspace } from "@/lib/api";
import { useT } from "@/lib/i18n";

/** So oft fragt die App nach, solange man bei jemandem zu Besuch ist. */
const REFRESH_MS = 20_000;

/**
 * Die Workspaces im Unternehmen und wessen man gerade ansieht. Gemerkt ist nur die Person, ihre Bots kommen immer
 * aus der neuesten Liste. Verliert sie den Zugang, ist man dadurch von selbst wieder im eigenen Workspace.
 */
export function useColleagues() {
  const { language } = useT();
  const [workspaces, setWorkspaces] = useState<TeamWorkspace[] | null>(null);
  const [visitedId, setVisitedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // `language` gehört dazu, weil das Backend die Aufgabe der Bots übersetzt liefert.
  const refresh = useCallback(async () => {
    try {
      const list = await api.workspaces();
      setWorkspaces(list);
      setVisitedId((id) => (list.some((item) => item.id === id) ? id : null));
      setError(null);
    } catch (failure) {
      setError((failure as Error).message);
    }
  }, [language]);

  useEffect(() => {
    if (!visitedId) return;
    void refresh();
    const timer = setInterval(() => void refresh(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [visitedId, refresh]);

  const visited = workspaces?.find((item) => item.id === visitedId) ?? null;
  return { workspaces, visited, error, refresh, visit: setVisitedId };
}
