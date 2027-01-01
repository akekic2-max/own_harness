import { useEffect, useState } from "react";
import { answers } from "./pcs";

const CALM_MS = 10_000;
const AWAY_MS = 3_000;
// Ein einzelner Aussetzer im Netz soll niemanden aus der Arbeit reißen.
const MISSES = 2;

/** Schaut regelmäßig, ob der gewählte PC noch antwortet. Der eigene wird nicht überwacht (`url` ist null). */
export function usePcAnswers(url: string | null): boolean {
  const [here, setHere] = useState(true);
  useEffect(() => {
    if (!url) return;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    let misses = 0;
    const look = async () => {
      misses = (await answers(url)) ? 0 : misses + 1;
      if (stopped) return;
      setHere(misses < MISSES);
      timer = setTimeout(look, misses ? AWAY_MS : CALM_MS);
    };
    void look();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [url]);
  return here;
}
