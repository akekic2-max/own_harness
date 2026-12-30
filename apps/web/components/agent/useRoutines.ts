import { useEffect, useState } from "react";
import { api, type Routine, type RoutinePatch, type RoutinePayload } from "@/lib/api";
import { useT } from "@/lib/i18n";

/**
 * Die Routinen eines Bots, immer auf dem neuesten Stand: Läuft eine, wird nachgeladen, bis sie fertig
 * ist. Klappt eine Aktion nicht, wirft sie einen Fehler mit der Meldung für die Person.
 */
export function useRoutines(agentId: string, onRefreshError: (message: string) => void) {
  const { language } = useT();
  const [routines, setRoutines] = useState<Routine[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pollKey, setPollKey] = useState(0);

  useEffect(() => {
    let active = true;
    setRoutines(null);
    setError(null);
    setPollKey(0);
    api
      .routines(agentId)
      .then((list) => {
        if (!active) return;
        setRoutines(list);
        if (list.some((routine) => routine.running)) setPollKey((key) => key + 1);
      })
      .catch((err: Error) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, [agentId, language]);

  // Lädt 3 Sekunden nach einem Start neu und dann alle 5 Sekunden, solange eine Routine läuft.
  // Verlässt man den Reiter, endet das.
  useEffect(() => {
    if (pollKey === 0) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      try {
        const list = await api.routines(agentId);
        if (cancelled) return;
        setRoutines(list);
        if (list.some((routine) => routine.running)) {
          timer = setTimeout(() => void refresh(), 5000);
        }
      } catch (failure) {
        if (!cancelled) onRefreshError((failure as Error).message);
      }
    };
    timer = setTimeout(() => void refresh(), 3000);
    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
    };
    // onRefreshError meldet nur und soll das Nachladen nicht neu starten.
  }, [pollKey, agentId]);

  // Setzt eine geänderte Routine an ihren alten Platz in der Liste.
  const replace = (updated: Routine) =>
    setRoutines((list) => list?.map((entry) => (entry.id === updated.id ? updated : entry)) ?? list);

  return {
    routines,
    error,
    update: async (routine: Routine, patch: RoutinePatch) =>
      replace(await api.updateRoutine(agentId, routine.id, patch)),
    run: async (routine: Routine) => {
      await api.runRoutine(agentId, routine.id);
      setRoutines(
        (list) =>
          list?.map((entry) => (entry.id === routine.id ? { ...entry, running: true } : entry)) ?? list,
      );
      setPollKey((key) => key + 1);
    },
    remove: async (routine: Routine) => {
      await api.deleteRoutine(agentId, routine.id);
      setRoutines((list) => list?.filter((entry) => entry.id !== routine.id) ?? list);
    },
    add: async (payload: RoutinePayload) => {
      const created = await api.addRoutine(agentId, payload);
      setRoutines((list) => [...(list ?? []), created]);
    },
  };
}
