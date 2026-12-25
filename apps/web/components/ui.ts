import type { CSSProperties } from "react";

/** Shared look of the windows and the colour everything inside them is mixed from. */

/** Sets the colour that `.tinted` in globals.css mixes all its tones from. */
export const tint = (color: string) => ({ "--tint": color }) as CSSProperties;

/** Calm grey for areas that concern all bots. Only the bots themselves bring colour there. */
export const APP_COLOR = "#434b5a";

export const windowCloseButton =
  "top-4 right-5 z-20 flex h-9 w-9 items-center justify-center rounded-full surface text-fg-muted hover:text-fg";
