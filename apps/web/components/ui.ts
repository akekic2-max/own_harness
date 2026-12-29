import type { CSSProperties } from "react";

/** Shared look of the windows, and the colour of a bot for single cards. */

/** Sets the colour that `.tinted` in globals.css mixes all its tones from. */
export const tint = (color: string) => ({ "--tint": color }) as CSSProperties;

// Runder Knopf oben rechts, zum Beispiel zum Schließen. Im App-Fenster steht er überall an derselben
// Stelle: links neben den Fensterknöpfen und auf ihrer Höhe. An `round-button` erkennt globals.css, dass
// dazwischen eine Trennlinie gehört.
export const roundButton =
  "round-button flex h-9 w-9 shrink-0 items-center justify-center rounded-full surface text-fg-muted hover:text-fg";

export const windowCloseButton =
  `absolute top-4 right-5 z-20 app-window:top-3 app-window:right-[calc(1rem+var(--window-buttons))] ${roundButton}`;

// Dunkle Fläche hinter einem Dialog. Im App-Fenster bleibt der obere Streifen frei, sonst läge der
// Schließen-Knopf in kleinen Fenstern unter den Fensterknöpfen.
export const dialogBackdrop =
  "fixed inset-0 z-40 flex items-center justify-center scrim animate-fade p-4 app-window:pt-(--titlebar-height)";

// Kopfzeile auf schmalen Bildschirmen. Rechts bleibt Platz für die Fensterknöpfe der App.
export const mobileHeader = "flex items-center gap-2 py-3 pr-[calc(1rem+var(--window-buttons))] pl-4 md:hidden";

// Kopfzeile über dem Chat. Ist die Seitenleiste zu, hält sie im App-Fenster an beiden Seiten den Platz
// für deren Knopf (4rem) und die Fensterknöpfe frei. Offen liegt die Leiste selbst darunter.
export const chatHeader = (panelOpen: boolean) =>
  `pointer-events-none absolute inset-x-0 top-0 z-10 hidden items-center justify-center px-4 py-3 md:flex ${
    panelOpen ? "" : "app-window:px-[calc(4rem+var(--window-buttons))]"
  }`;

// Der Name in der Mitte. Im App-Fenster begrenzt ihn schon der Rand der Kopfzeile.
export const chatHeaderPill =
  "pointer-events-auto flex max-w-[60%] min-w-0 items-center gap-2 rounded-full border border-stroke bg-raised/80 py-1 pr-3 pl-1 text-sm font-semibold shadow-pop backdrop-blur-xl hover:border-stroke-strong app-window:max-w-full";

// Öffnet die Seitenleiste. Ist sie offen, übernimmt ihr eigenes X an derselben Stelle.
export const panelOpenButton =
  `pointer-events-auto absolute top-3 right-[calc(1rem+var(--window-buttons))] ${roundButton}`;
