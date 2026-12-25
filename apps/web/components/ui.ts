/** Shared look of the full-window overlays (bot, new bot, knowledge, goals, approvals). */

/**
 * Banner behind a window header: a dark band in the given colour with a diagonal light streak.
 *
 * The band ends in a hard edge; the avatar or title sits on that edge.
 *
 * @param color Any CSS colour, e.g. a bot colour or `var(--accent)`.
 * @returns A `background-image` value.
 */
export function windowBanner(color: string): string {
  const tint = (share: number) => `color-mix(in srgb, ${color} ${share}%, transparent)`;
  const shade = (share: number) => `color-mix(in srgb, ${color} ${share}%, #000)`;
  return [
    `linear-gradient(118deg, transparent 13%, ${tint(16)} 17%, ${tint(62)} 20.5%, ${tint(20)} 23%, transparent 29%)`,
    `linear-gradient(118deg, transparent 2%, ${tint(14)} 9%, transparent 15%)`,
    `repeating-linear-gradient(90deg, transparent 0, rgb(255 255 255 / 0.035) 96px, transparent 210px)`,
    `linear-gradient(90deg, ${shade(30)} 0%, ${shade(17)} 42%, ${shade(26)} 100%)`,
  ].join(", ");
}

/** Height of the banner band. */
export const windowBannerHeight = "h-[124px]";

/** Round close button of a window; it stays in the corner while the banner scrolls away. */
export const windowCloseButton =
  "fixed top-4 right-5 z-20 flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-black/45 text-white/85 backdrop-blur hover:bg-black/65 hover:text-white";
