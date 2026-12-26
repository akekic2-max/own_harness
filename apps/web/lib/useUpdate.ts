"use client";

import { useCallback, useEffect, useState } from "react";
import { api, type UpdatePlace, type UpdateStatus } from "@/lib/api";

const POLL_MS = 2000;

/** Follows an update on this device or on the server, also while the app restarts. */
export function useUpdate(place: UpdatePlace) {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);
  const updating = status?.managed === true && status.phase !== "idle";

  // Während des Neustarts antwortet niemand. Dann bleibt der letzte Stand stehen, und die nächste
  // Abfrage versucht es wieder.
  const refresh = useCallback(async () => {
    try {
      const next = await api.updateStatus(place);
      setStatus(next);
      return next;
    } catch {
      return null;
    }
  }, [place]);

  useEffect(() => void refresh(), [refresh]);

  useEffect(() => {
    if (!updating) return;
    const timer = setInterval(() => {
      void refresh().then((next) => {
        if (next?.managed && next.phase === "idle" && !next.error) setFinished(true);
      });
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [updating, refresh]);

  async function start() {
    setError(null);
    try {
      await api.startUpdate(place);
      await refresh();
    } catch (failure) {
      setError((failure as Error).message);
    }
  }

  return { status, error, finished, start };
}
