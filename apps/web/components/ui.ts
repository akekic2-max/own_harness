import type { CSSProperties } from "react";

/** Aussehen, das mehrere Ansichten teilen. */

// Helle Fläche mit runden Ecken, auf der der Chat und die Bereiche liegen. Auf dem Handy füllt sie den
// ganzen Bildschirm.
export const chatSurface = "overflow-hidden bg-pane md:rounded-3xl";

// Runder Knopf, in dem nur ein Symbol steht.
export const iconButton =
  "flex h-9.5 w-9.5 shrink-0 items-center justify-center rounded-full text-fg hover:bg-hover";

// Knopf in der Zeile mit den Tabs. Solange offen ist, was er zeigt, bleibt er hervorgehoben.
export const tabAction =
  "flex h-9 shrink-0 items-center gap-2 rounded-full pr-3.5 pl-2.5 text-base font-medium text-fg-muted hover:bg-hover hover:text-fg aria-expanded:bg-hover aria-expanded:text-fg";

// Ein Reiter innerhalb eines Bereichs. Der gewählte ist dunkel gefüllt.
export const pillTab =
  "flex h-10 shrink-0 items-center rounded-full px-4.25 text-left text-base font-medium text-fg-muted hover:bg-hover hover:text-fg aria-[current=page]:bg-primary aria-[current=page]:font-semibold aria-[current=page]:text-primary-fg";

// Schließt ein Fenster, das über dem Chat liegt. Es steht auf der Höhe des Titels.
export const windowCloseButton = `absolute top-12.25 right-11 z-20 ${iconButton}`;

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
  "flex gap-1.5 overflow-x-auto [scrollbar-width:none] max-md:-mx-5 max-md:px-5 md:flex-wrap";

// Kleine Überschrift über einer Gruppe in der Spalte links.
export const sectionHeading = "px-3 pt-4 pb-1.25 text-sm font-medium text-fg-muted";

// Eine Zeile in den Listen der Bereiche. Ihre Fläche unter der Maus ragt an beiden Seiten etwas heraus.
export const listRow = "-mx-3.5 flex min-h-18 items-center gap-4 rounded-2xl px-3.5 py-2.5 text-left";

// Graues Feld für ein Symbol oder Logo am Anfang einer Zeile.
export const iconBox =
  "flex h-11.5 w-11.5 shrink-0 items-center justify-center rounded-[0.875rem] bg-card text-xl font-bold [&>svg]:size-6.25";

// Zwei Spalten, wenn genug Platz ist.
export const twoColumns = "grid gap-x-14 lg:grid-cols-2";

// Überschrift über einer Liste.
export const listHeading = "mt-6.5 mb-1.5 text-lg font-semibold";

// Großes Eingabefeld eines Formulars und die Beschriftung darüber.
export const formField =
  "focus-field w-full rounded-2xl border border-transparent bg-field px-4 py-3 text-md";
export const formLabel = "mb-1.75 block text-base font-semibold";

// Graue Karte für das, was auf die Person wartet: links die Figur, rechts die Frage.
export const questionCard = "surface flex items-center gap-5.5 rounded-3xl px-6 py-5.5 max-md:flex-col max-md:items-start max-md:gap-3 max-md:p-5";

// Auswahlfeld in Form eines Knopfes.
export const selectField =
  "h-10 shrink-0 cursor-pointer rounded-full border-r-12 border-transparent bg-field pl-4 text-base font-medium focus-visible:outline-2";

// Überschrift eines Themas in den Einstellungen.
export const settingsHeading = "text-2xl font-semibold md:leading-11.5";
