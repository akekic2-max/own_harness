"use client";

import { useCallback, useEffect, useState } from "react";
import { isAnswering } from "@/lib/answering";
import { api, type UpdatePlace, type UpdateStatus } from "@/lib/api";

const POLL_MS = 2000;

/** Verfolgt ein Update auf diesem Gerät oder dem Server, auch während die App neu startet. */
export function useUpdate(place: UpdatePlace) {
  const [status, setStatus] = useState<UpdateStatus | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);
  const updating = status?.managed === true && status.phase !== "idle";

  // „undefined“ heißt: noch keine Antwort. „null“ heißt: niemand hat je geantwortet.
  // Während des Neustarts antwortet niemand. Dann bleibt der letzte Stand stehen, und die nächste
  // Abfrage versucht es wieder.
  const refresh = useCallback(async () => {
    try {
      const next = await api.updateStatus(place);
      setStatus(next);
      return next;
    } catch {
      setStatus((last) => last ?? null);
      return null;
    }
  }, [place]);

  useEffect(() => void refresh(), [refresh]);

  // Nach einem Update dieses Geräts zeigt der Bildschirm noch die alte Oberfläche, darum lädt sie von selbst
  // neu. Trifft gerade eine Antwort ein, erscheint stattdessen der Knopf dafür. Das eigene Fenster der App
  // startet sogar ganz neu, siehe apps/desktop/newVersion.js.
  useEffect(() => {
    if (!updating) return;
    const timer = setInterval(() => {
      void refresh().then((next) => {
        if (!next?.managed || next.phase !== "idle" || next.error) return;
        if (place === "device" && !isAnswering()) window.location.reload();
        else setFinished(true);
      });
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [updating, refresh, place]);

  async function start() {
    setError(null);
    try {
      await api.startUpdate(place);
      await refresh();
    } catch (failure) {
      setError((failure as Error).message);
    }
  }

  return { status, error, finished, refresh, start };
}
