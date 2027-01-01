import { useSyncExternalStore } from "react";

/** Breit genug, damit Chat und Vorschau nebeneinander passen. */
export const WIDE_SCREEN = "(min-width: 1024px)";

/** Hier gilt der Aufbau fürs Handy. Derselbe Wert steckt in „md:“ bei den Klassen. */
export const PHONE = "(max-width: 767px)";

/** Ein echtes Handy, kein schmales Fenster am Computer. In den Klassen heißt das „max-md:pointer-coarse:“. */
export const HANDHELD = `${PHONE} and (pointer: coarse)`;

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
