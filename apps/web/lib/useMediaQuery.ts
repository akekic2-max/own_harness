import { useSyncExternalStore } from "react";

/** Breit genug, damit Chat und Vorschau nebeneinander passen. */
export const WIDE_SCREEN = "(min-width: 1024px)";

/** Ob das Fenster gerade zu dieser Bedingung passt. Beim Bauen gibt es kein Fenster, dort gilt „nein“. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const media = matchMedia(query);
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    },
    () => matchMedia(query).matches,
    () => false,
  );
}
