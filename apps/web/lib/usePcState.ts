import { useCallback, useEffect, useState } from "react";
import { api, isLockedOut } from "./api";
import { isUnreachable } from "./connection";

const CALM_MS = 10_000;
const TROUBLE_MS = 3_000;
// Ein einzelner Aussetzer im Netz soll niemanden aus der Arbeit reißen.
const MISSES = 2;

/** „away“: antwortet nicht. „locked“: nimmt den Zugangscode nicht mehr an. */
export type PcState = "here" | "away" | "locked";

/** Schaut regelmäßig, ob der gewählte PC noch antwortet, und auf Wunsch sofort. Ohne `watching` passiert nichts. */
export function usePcState(watching: boolean): [PcState, () => void] {
  const [state, setState] = useState<PcState>("here");
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!watching) return;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    let misses = 0;
    const look = async () => {
      const now = await pcState();
      if (stopped) return;
      misses = now === "here" ? 0 : misses + 1;
      if (now === "here" || misses >= MISSES) setState(now);
      timer = setTimeout(look, misses ? TROUBLE_MS : CALM_MS);
    };
    void look();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [watching, round]);
  const retry = useCallback(() => setRound((count) => count + 1), []);
  return [state, retry];
}

async function pcState(): Promise<PcState> {
  try {
    await api.setup();
  } catch (failure) {
    if (isUnreachable(failure)) return "away";
    if (isLockedOut(failure)) return "locked";
  }
  return "here";
}
