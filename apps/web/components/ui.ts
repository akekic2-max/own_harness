import type { CSSProperties } from "react";

/** Aussehen, das mehrere Ansichten teilen. */

// Helle Fläche mit runden Ecken, auf der der Chat und die Bereiche liegen. Auf dem Handy füllt sie den
// ganzen Bildschirm.
export const chatSurface = "overflow-hidden bg-pane md:rounded-3xl";

// Runder Knopf, in dem nur ein Symbol steht.
export const iconButton =
  "flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-fg-muted hover:bg-hover hover:text-fg";

// Knopf in der Zeile mit den Tabs. Solange offen ist, was er zeigt, bleibt er hervorgehoben.
export const tabAction =
  "flex h-9 shrink-0 items-center gap-2 rounded-full px-3.5 text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg aria-expanded:bg-hover aria-expanded:text-fg";

// Ein Reiter innerhalb eines Bereichs. Der gewählte ist dunkel gefüllt.
export const pillTab =
  "flex h-10 shrink-0 items-center rounded-full px-4.5 text-left text-base font-medium text-fg-muted hover:bg-hover hover:text-fg aria-[current=page]:bg-primary aria-[current=page]:text-primary-fg";

// Schließt ein Fenster, das über dem Chat liegt.
export const windowCloseButton = `absolute top-5 right-5 z-20 ${iconButton}`;

// Für Ansichten ohne Tabs: Oben bleibt nur der kleine Abstand zum Rand, im App-Fenster der Streifen mit den
// Fensterknöpfen, an dem man es verschiebt.
export const withoutTabs = {
  "--tabs-height": "var(--top-gap)",
} as CSSProperties;

// Dunkle Fläche hinter einem Dialog. Im App-Fenster bleibt der obere Streifen frei, sonst läge der
// Schließen-Knopf in kleinen Fenstern unter den Fensterknöpfen.
export const dialogBackdrop =
  "fixed inset-0 z-40 flex items-center justify-center scrim animate-fade p-4 app-window:pt-(--titlebar-height)";

/** Karte zum Auswählen. Ein Rahmen zeigt, welche gewählt ist. */
export const choiceCard =
  "rounded-2xl surface ring-2 ring-transparent ring-inset hover:bg-active aria-pressed:ring-fg";

// Reihe aus Reitern. Auf dem Handy lässt sie sich zur Seite schieben, statt mehrere Zeilen zu füllen.
export const pillTabs =
  "flex gap-1 overflow-x-auto [scrollbar-width:none] max-md:-mx-5 max-md:px-5 md:flex-wrap";

// Kleine Überschrift über einer Gruppe in der Spalte links.
export const sectionHeading = "px-3 pb-1.5 text-sm font-medium text-fg-muted";
