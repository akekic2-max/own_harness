/** Shared look of the full-window overlays (bot, new bot, knowledge, goals). */

/**
 * Ambient banner behind a window header: two soft glows in the given colour that fade into the page.
 *
 * @param color Any CSS colour, e.g. a bot colour or `var(--accent)`.
 * @returns A `background-image` value.
 */
export function windowBanner(color: string): string {
  return [
    `radial-gradient(48% 190% at 14% -50%, color-mix(in srgb, ${color} 60%, transparent) 0%, transparent 70%)`,
    `radial-gradient(38% 160% at 86% -60%, color-mix(in srgb, ${color} 34%, transparent) 0%, transparent 72%)`,
    `linear-gradient(to bottom, color-mix(in srgb, ${color} 9%, var(--chrome)) 0%, var(--chrome) 100%)`,
  ].join(", ");
}

/** Round close button that floats on a window banner. */
export const windowCloseButton =
  "absolute top-4 right-4 flex h-9 w-9 items-center justify-center rounded-full border border-stroke bg-raised/80 text-fg-muted shadow-control backdrop-blur hover:bg-raised hover:text-fg";
