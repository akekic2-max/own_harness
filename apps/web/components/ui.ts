import type { CSSProperties } from "react";

/** Shared look of the windows, and the colour of a bot for single cards. */

/** Sets the colour that `.tinted` in globals.css mixes all its tones from. */
export const tint = (color: string) => ({ "--tint": color }) as CSSProperties;

export const windowCloseButton =
  "top-4 app-window:top-3 right-[calc(1.25rem+var(--window-buttons))] z-20 flex h-9 w-9 items-center justify-center rounded-full surface text-fg-muted hover:text-fg";
