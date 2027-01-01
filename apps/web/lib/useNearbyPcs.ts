import { useEffect, useState } from "react";
import { api, type NearbyPc } from "./api";

const SEARCH_MS = 3000;

/**
 * Sucht andere PCs im Tailscale-Netz, solange der Dialog offen ist. Zu finden ist einer erst, wenn dort der Code
 * zu sehen ist. `found` ist null, bis die erste Suche vorbei ist.
 */
export function useNearbyPcs(): { found: NearbyPc[] | null; problem: string | null } {
  const [found, setFound] = useState<NearbyPc[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const search = async () => {
      try {
        const pcs = await api.nearbyPcs();
        if (stopped) return;
        setFound(pcs);
        setProblem(null);
      } catch (failure) {
        if (stopped) return;
        setFound([]);
        setProblem((failure as Error).message);
      }
      timer = setTimeout(search, SEARCH_MS);
    };
    void search();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);
  return { found, problem };
}
