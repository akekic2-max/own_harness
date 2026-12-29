"use client";

import { useSyncExternalStore } from "react";

// Ein leerer Titel reicht nicht: Dann schreibt der Browser die Adresse in die Leiste. Dieses Zeichen
// hat keine Breite und gilt trotzdem als Titel. live_check.py sucht unter Windows danach.
const INVISIBLE_TITLE = "\u200b";

// Nur der Browser weiß, in welchem Fenster er läuft, der Server nicht. Der Hook unten nimmt deshalb
// erst den Namen und fragt dann einmal nach. Ändern kann sich die Antwort nicht.
const isAppWindow = () => matchMedia("(display-mode: standalone)").matches;
const neverChanges = () => () => {};

/**
 * Lässt die Titelleiste leer, wenn die App in ihrem eigenen Fenster läuft. Im normalen Browser-Tab
 * bleibt der Name stehen, dort braucht man ihn zum Wiederfinden. Der Titel steht deshalb nicht in
 * den Metadaten im Layout, obwohl Next.js das empfiehlt: Es würde ihn nach dem Laden wieder überschreiben.
 */
export function WindowTitle() {
  const appWindow = useSyncExternalStore(neverChanges, isAppWindow, () => false);
  return <title>{appWindow ? INVISIBLE_TITLE : "Marketing Harness"}</title>;
}
