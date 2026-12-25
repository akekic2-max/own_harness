import type { CSSProperties } from "react";

/** ENTWURF. Gemeinsames Aussehen der Fenster und die Farbe des Bots. */

/** Setzt die Farbe, aus der `.tinted` alle Töne mischt. */
export const tint = (color: string) => ({ "--tint": color }) as CSSProperties;

/** Ruhiges Grau für Bereiche, die alle Bots betreffen. Farbe bringen dort nur die Bots selbst. */
export const APP_COLOR = "#434b5a";

export const windowWash = "pointer-events-none absolute inset-x-0 top-0 h-60 wash";

export const windowCloseButton =
  "fixed top-4 right-5 z-20 flex h-9 w-9 items-center justify-center rounded-full surface text-fg-muted hover:text-fg";

/** Der Bereich liegt wie der Chat neben der Seitenleiste, statt alles zu verdecken. */
export const windowPane =
  "tinted fixed inset-0 z-10 flex animate-fade flex-col overflow-hidden text-fg shadow-pane md:inset-y-2 md:right-2 md:left-(--sidebar-width) md:rounded-2xl";

/** ENTWURF: Mit `?v=b` in der Adresse erscheint die zweite Variante. */
export const showsVariantB = () => new URLSearchParams(window.location.search).get("v") === "b";
