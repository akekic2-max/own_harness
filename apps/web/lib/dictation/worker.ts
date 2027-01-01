import type { Language } from "@/lib/i18n";
import { startEngine, type Engine } from "./engine";
import { startLanguageDetector, type LanguageDetector } from "./languageDetector";

/**
 * Lässt die Spracherkennung neben der Oberfläche laufen, damit diese nicht einfriert.
 * `prepare` lädt nur, `detect` nennt die gesprochene Sprache, `recognize` liefert den Text.
 */
export type WorkerTask =
  | { task: "prepare"; language: Language }
  | { task: "detect"; samples: Float32Array }
  | { task: "recognize"; language: Language; samples: Float32Array };
export type WorkerRequest = WorkerTask & { id: number };

/** Was eine Aufgabe liefert: Text, eine Sprache oder nichts. */
export type WorkerResult = string | null;
export type WorkerReply = { id: number; result: WorkerResult } | { id: number; error: string };

const engines = new Map<Language, Promise<Engine>>();
let languageDetector: Promise<LanguageDetector> | null = null;

// Jedes Modell startet nur einmal und bleibt dann bereit.
function engineFor(language: Language): Promise<Engine> {
  const running = engines.get(language) ?? startEngine(language);
  engines.set(language, running);
  return running;
}

function readyLanguageDetector(): Promise<LanguageDetector> {
  languageDetector ??= startLanguageDetector();
  return languageDetector;
}

// Erledigt eine Aufgabe und liefert ihr Ergebnis.
async function run(request: WorkerTask): Promise<WorkerResult> {
  switch (request.task) {
    case "prepare":
      // Nacheinander, sonst kämen die gemeinsamen Dateien beim ersten Mal doppelt aus dem Internet.
      await readyLanguageDetector();
      await engineFor(request.language);
      return null;
    case "detect":
      return (await readyLanguageDetector())(request.samples);
    case "recognize":
      return (await engineFor(request.language))(request.samples);
  }
}

self.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  const { id } = data;
  try {
    self.postMessage({ id, result: await run(data) } satisfies WorkerReply);
  } catch (error) {
    // Nach einem Fehler beginnt der nächste Versuch von vorn. Die Dateien liegen dann schon bereit.
    engines.clear();
    languageDetector = null;
    self.postMessage({ id, error: (error as Error).message } satisfies WorkerReply);
  }
};
