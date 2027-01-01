import type { Language } from "@/lib/i18n";

const KEY = "dictationLanguage";

/**
 * Die zuletzt diktierte Sprache. Sie wird schon während des Sprechens geladen und gilt, wenn ein
 * Diktat zu kurz ist, um seine Sprache zu erkennen. Beim ersten Mal hilft die der Oberfläche.
 */
export function expectedLanguage(ofInterface: Language): Language {
  return (localStorage.getItem(KEY) as Language | null) ?? ofInterface;
}

/** Merkt sich die Sprache in diesem Browser, auch nach dem Neuladen. */
export function rememberLanguage(language: Language) {
  localStorage.setItem(KEY, language);
}
