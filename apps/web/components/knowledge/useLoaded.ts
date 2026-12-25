import { useCallback, useEffect, useState } from "react";

/**
 * Loads data and keeps showing the old data while it loads again. It loads again when `load` or
 * `version` changes, so `load` must stay the same between renders.
 */
export function useLoaded<Data>(load: () => Promise<Data>, version: number | string) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    load().then(
      (next) => {
        if (!active) return;
        setData(next);
        setError(null);
      },
      (failure: unknown) => active && setError((failure as Error).message),
    );
    return () => {
      active = false;
    };
  }, [load, version, attempt]);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  return { data, error, retry };
}
