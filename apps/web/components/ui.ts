import type { CSSProperties } from "react";

/** Shared look of the windows, and the colour of a bot for single cards. */

/** Sets the colour that `.tinted` in globals.css mixes all its tones from. */
export const tint = (color: string) => ({ "--tint": color }) as CSSProperties;

export const windowCloseButton =
  "top-4 app-window:top-3 right-[calc(1.25rem+var(--window-buttons))] z-20 flex h-9 w-9 items-center justify-center rounded-full surface text-fg-muted hover:text-fg";

// Dunkle Fläche hinter einem Dialog. Im App-Fenster bleibt der obere Streifen frei, sonst läge der
// Schließen-Knopf in kleinen Fenstern unter den Fensterknöpfen.
export const dialogBackdrop =
  "fixed inset-0 z-40 flex items-center justify-center scrim animate-fade p-4 app-window:pt-(--titlebar-height)";

// Kopfzeile auf schmalen Bildschirmen. Rechts bleibt Platz für die Fensterknöpfe der App.
export const mobileHeader = "flex items-center gap-2 py-3 pr-[calc(1rem+var(--window-buttons))] pl-4 md:hidden";

// Kopfzeile über dem Chat. Im App-Fenster hält sie an beiden Seiten den Platz für den Knopf der
// Seitenleiste frei (3.5rem). Ist die Leiste zu, kommen daneben noch die Fensterknöpfe dazu.
export const chatHeader = (panelOpen: boolean) =>
  `pointer-events-none absolute inset-x-0 top-0 z-10 hidden items-center justify-center px-4 py-3 md:flex ${
    panelOpen ? "app-window:px-14" : "app-window:px-[calc(3.5rem+var(--window-buttons))]"
  }`;

// Der Name in der Mitte. Im App-Fenster begrenzt ihn schon der Rand der Kopfzeile.
export const chatHeaderPill =
  "pointer-events-auto flex max-w-[60%] min-w-0 items-center gap-2 rounded-full border border-stroke bg-raised/80 py-1 pr-3 pl-1 text-sm font-semibold shadow-pop backdrop-blur-xl hover:border-stroke-strong app-window:max-w-full";

// Knopf für die Seitenleiste. Ist sie offen, liegt sie selbst unter den Fensterknöpfen.
export const panelToggle = (panelOpen: boolean) =>
  `pointer-events-auto absolute flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-fg-muted hover:bg-hover hover:text-fg aria-pressed:text-fg ${
    panelOpen ? "right-3" : "right-[calc(0.75rem+var(--window-buttons))]"
  }`;
