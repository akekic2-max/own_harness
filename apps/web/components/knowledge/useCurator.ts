import { useCallback, useEffect, useRef, useState } from "react";
import { api, type CuratorPatch, type CuratorStatus } from "@/lib/api";

const POLL_INTERVAL_MS = 5000;

/** Settings and state of the nightly check. `onFinished` runs when a check that was running ends. */
export function useCurator(onFinished: () => void) {
  const [curator, setCurator] = useState<CuratorStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const latestSave = useRef(0);

  const load = useCallback(
    () =>
      api.curator().then(
        (next) => {
          setCurator(next);
          setError(null);
        },
        (failure: unknown) => setError((failure as Error).message),
      ),
    [],
  );
  useEffect(() => void load(), [load]);

  // Solange die Prüfung läuft, wird regelmäßig nachgesehen.
  const running = curator?.running ?? false;
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && !running) onFinished();
    wasRunning.current = running;
    if (!running) return;
    const timer = window.setInterval(() => void load(), POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [running, load, onFinished]);

  // Bei schnellen Klicks zählt nur die letzte Antwort, sonst spränge die Anzeige zurück.
  async function save(patch: CuratorPatch) {
    const ticket = ++latestSave.current;
    setSaving(true);
    setError(null);
    try {
      const next = await api.updateCurator(patch);
      if (ticket === latestSave.current) setCurator(next);
    } catch (failure) {
      if (ticket === latestSave.current) setError((failure as Error).message);
    } finally {
      if (ticket === latestSave.current) setSaving(false);
    }
  }

  async function run() {
    setSaving(true);
    setError(null);
    try {
      await api.runCurator();
      setCurator((current) => current && { ...current, running: true });
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return { curator, error, saving, load, save, run };
}
