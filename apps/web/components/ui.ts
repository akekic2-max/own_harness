import type { CSSProperties } from "react";

/** Shared look of the windows, and the colour of a bot for single cards. */

/** Sets the colour that `.tinted` in globals.css mixes all its tones from. */
export const tint = (color: string) => ({ "--tint": color }) as CSSProperties;

// Runder Knopf oben rechts. Im App-Fenster hängt an ihm eine feine Linie, die ihn von den
// Fensterknöpfen trennt. So ist die Linie nur da, wenn auch der Knopf zu sehen ist. Beim Drüberfahren
// bleibt er liegen, sonst hüpfte die Linie mit.
const roundButton =
  "flex h-9 w-9 shrink-0 items-center justify-center rounded-full surface text-fg-muted hover:transform-none! hover:text-fg app-window:after:pointer-events-none app-window:after:absolute app-window:after:inset-y-1.5 app-window:after:-right-[14px] app-window:after:w-px app-window:after:bg-stroke-strong app-window:after:content-['']";

// Fester Platz oben rechts, siehe globals.css. So wechseln Öffnen und Schließen an derselben Stelle.
const roundButtonPlace = "absolute top-(--round-button-top) right-(--round-button-right)";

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

// Kopfzeile auf schmalen Bildschirmen. Rechts bleibt Platz für die Fensterknöpfe der App.
export const mobileHeader = "flex items-center gap-2 py-3 pr-[calc(1rem+var(--window-buttons))] pl-4 md:hidden";

// Kopfzeile über dem Chat. Ist die Seitenleiste zu, hält sie im App-Fenster rechts den Platz für deren
// Knopf (4rem) und die Fensterknöpfe frei. In breiten Fenstern auch links, damit der Name mittig steht;
// in schmalen bliebe ihm sonst kein Platz. Ist die Seitenleiste offen, liegt sie unter den Knöpfen.
export const chatHeader = (panelOpen: boolean) =>
  `pointer-events-none absolute inset-x-0 top-0 z-10 hidden items-center justify-center px-4 py-3 md:flex ${
    panelOpen ? "" : "app-window:pr-[calc(4rem+var(--window-buttons))] app-window:lg:pl-[calc(4rem+var(--window-buttons))]"
  }`;

// Der Name in der Mitte. Im App-Fenster begrenzt ihn schon der Rand der Kopfzeile.
export const chatHeaderPill =
  "pointer-events-auto flex max-w-[60%] min-w-0 items-center gap-2 rounded-full border border-stroke bg-raised/80 py-1 pr-3 pl-1 text-sm font-semibold shadow-pop backdrop-blur-xl hover:border-stroke-strong app-window:max-w-full";
