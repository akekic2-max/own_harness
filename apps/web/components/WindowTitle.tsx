"use client";

import { useSyncExternalStore } from "react";

// Ein leerer Titel reicht nicht: Dann schreibt der Browser die Adresse in die Leiste. Dieses Zeichen
// hat keine Breite und gilt trotzdem als Titel.
const INVISIBLE_TITLE = "\u200b";

const isAppWindow = () => matchMedia("(display-mode: standalone)").matches;
const neverChanges = () => () => {};

/**
 * Lässt die Titelleiste leer, wenn die App in ihrem eigenen Fenster läuft. Im normalen Browser-Tab
 * bleibt der Name stehen, dort braucht man ihn zum Wiederfinden. Der Titel steht deshalb nicht in
 * den Metadaten im Layout: Next.js würde ihn nach dem Laden wieder überschreiben.
 */
export function WindowTitle() {
  const appWindow = useSyncExternalStore(neverChanges, isAppWindow, () => false);
  return <title>{appWindow ? INVISIBLE_TITLE : "Marketing Harness"}</title>;
}
