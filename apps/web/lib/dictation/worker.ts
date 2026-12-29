import type { Language } from "@/lib/i18n";
import { startEngine, type Engine } from "./engine";

/**
 * Lässt die Spracherkennung neben der Oberfläche laufen, damit diese nicht einfriert.
 * Ohne `samples` wird nur geladen.
 */
export type WorkerRequest = { id: number; language: Language; samples?: Float32Array };
export type WorkerReply = { id: number; text: string } | { id: number; error: string };

const engines = new Map<Language, Promise<Engine>>();

function engineFor(language: Language): Promise<Engine> {
  const running = engines.get(language) ?? startEngine(language);
  engines.set(language, running);
  return running;
}

self.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  const { id, language, samples } = data;
  try {
    const engine = await engineFor(language);
    self.postMessage({ id, text: samples ? engine(samples) : "" } satisfies WorkerReply);
  } catch (error) {
    // Nach einem Fehler beginnt der nächste Versuch von vorn.
    engines.delete(language);
    self.postMessage({ id, error: (error as Error).message } satisfies WorkerReply);
  }
};
