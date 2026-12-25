import type { CSSProperties } from "react";

/** ENTWURF. Gemeinsames Aussehen der Fenster und die Farbe des Bots. */

/** Setzt die Farbe, aus der `.tinted` alle Töne mischt. */
export const tint = (color: string) => ({ "--tint": color }) as CSSProperties;

/** Farbe für Fenster, die alle Bots betreffen. */
export const APP_COLOR = "#2563eb";

export const windowWash = "pointer-events-none absolute inset-x-0 top-0 h-60 wash";

export const windowCloseButton =
  "fixed top-4 right-5 z-20 flex h-9 w-9 items-center justify-center rounded-full surface text-fg-muted hover:text-fg";
