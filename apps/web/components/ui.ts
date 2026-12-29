import type { CSSProperties } from "react";

/** Shared look of the windows, and the colour of a bot for single cards. */

/** Sets the colour that `.tinted` in globals.css mixes all its tones from. */
export const tint = (color: string) => ({ "--tint": color }) as CSSProperties;

export const windowCloseButton =
  "top-4 app-window:top-3 right-[calc(1.25rem+var(--window-buttons))] z-20 flex h-9 w-9 items-center justify-center rounded-full surface text-fg-muted hover:text-fg";

// Kopfzeile über dem Chat. Der Knopf für die Seitenleiste macht den Fensterknöpfen der App Platz,
// solange die Leiste zu ist. Offen liegt sie selbst unter den Fensterknöpfen.
export const mobileHeader = "flex items-center gap-2 py-3 pr-[calc(1rem+var(--window-buttons))] pl-4 md:hidden";

export const chatHeader = (panelOpen: boolean) =>
  `pointer-events-none absolute inset-x-0 top-0 z-10 hidden items-center justify-center py-3 md:flex ${
    panelOpen ? "px-4" : "px-4 app-window:px-[calc(3.5rem+var(--window-buttons))]"
  }`;

export const chatHeaderPill =
  "pointer-events-auto flex max-w-[60%] min-w-0 items-center gap-2 rounded-full border border-stroke bg-raised/80 py-1 pr-3 pl-1 text-sm font-semibold shadow-pop backdrop-blur-xl hover:border-stroke-strong app-window:max-w-full";

export const panelToggle = (panelOpen: boolean) =>
  `pointer-events-auto absolute flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-fg-muted hover:bg-hover hover:text-fg aria-pressed:text-fg ${
    panelOpen ? "right-3" : "right-[calc(0.75rem+var(--window-buttons))]"
  }`;
