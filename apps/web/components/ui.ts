import type { CSSProperties } from "react";

/** Shared look of the windows, and the colour of a bot for single cards. */

/** Sets the colour that `.tinted` in globals.css mixes all its tones from. */
export const tint = (color: string) => ({ "--tint": color }) as CSSProperties;

// Helle Fläche mit runden Ecken, auf der der Chat und die Fenster darüber liegen. Auf dem Handy reicht
// sie bis an den Rand und hat nur oben eine Linie. Der gewählte Tab (`.tab-shape`) führt sie weiter.
export const chatSurface =
  "overflow-hidden border-t border-stroke-strong bg-pane md:rounded-2xl md:border";

// Gewählter Eintrag in Leiste und Menü. Er soll überall gleich hervorstehen.
export const pickedEntry = "aria-[current=page]:bg-picked aria-[current=page]:shadow-picked";

// Runder Knopf oben rechts. Beim Drüberfahren bleibt er liegen.
const roundButton =
  "flex h-9 w-9 shrink-0 items-center justify-center rounded-full surface text-fg-muted hover:transform-none! hover:text-fg";

// Fester Platz oben rechts. So wechseln Öffnen und Schließen an derselben Stelle.
const roundButtonPlace = "absolute top-3 right-4";

// Schließt ein Fenster, das über dem Chat liegt.
export const windowCloseButton = `${roundButtonPlace} z-20 ${roundButton}`;

// Öffnet die Seitenleiste. Ist sie offen, übernimmt ihr eigenes X an derselben Stelle.
export const panelOpenButton = `${roundButtonPlace} pointer-events-auto ${roundButton}`;

// Schließt die Seitenleiste. Der Platz kommt hier vom Rand der Leiste, damit ihr Inhalt darunter beginnt.
export const panelCloseButton = `relative ${roundButton}`;

// Dunkle Fläche hinter einem Dialog. Im App-Fenster bleibt der obere Streifen frei, sonst läge der
// Schließen-Knopf in kleinen Fenstern unter den Fensterknöpfen.
export const dialogBackdrop =
  "fixed inset-0 z-40 flex items-center justify-center scrim animate-fade p-4 app-window:pt-(--titlebar-height)";

// Kopfzeile auf schmalen Bildschirmen.
export const mobileHeader = "flex items-center gap-2 px-4 py-3 md:hidden";

// Kopfzeile über dem Chat.
export const chatHeader =
  "pointer-events-none absolute inset-x-0 top-0 z-10 hidden items-center justify-center px-4 py-3 md:flex";

// Der Name in der Mitte.
export const chatHeaderPill =
  "pointer-events-auto flex max-w-[60%] min-w-0 items-center gap-2 rounded-full border border-stroke bg-raised/80 py-1 pr-3 pl-1 text-sm font-semibold shadow-pop backdrop-blur-xl hover:border-stroke-strong";
