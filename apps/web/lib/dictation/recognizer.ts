import type { Language } from "@/lib/i18n";
import type { WorkerReply, WorkerRequest } from "./worker";

/**
 * Die Spracherkennung, wie der Rest der App sie sieht. Alles über TinyASR steckt dahinter, darum
 * lässt sie sich austauschen, ohne die Oberfläche anzufassen.
 */

type Waiting = { resolve: (text: string) => void; reject: (error: Error) => void };

const waiting = new Map<number, Waiting>();
let worker: Worker | null = null;
let lastId = 0;

// Ein einziger Worker für die ganze App, damit das Modell nur einmal im Speicher liegt.
function startWorker(): Worker {
  const started = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  started.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
    const request = waiting.get(data.id);
    waiting.delete(data.id);
    if ("error" in data) request?.reject(new Error(data.error));
    else request?.resolve(data.text);
  };
  // Startet er gar nicht erst, wartet sonst jede Anfrage ewig.
  started.onerror = (event) => {
    for (const request of waiting.values()) request.reject(new Error(event.message));
    waiting.clear();
    started.terminate();
    worker = null;
  };
  return started;
}

// Die Nummer ordnet jede Antwort ihrer Anfrage zu.
function ask(request: Omit<WorkerRequest, "id">): Promise<string> {
  worker ??= startWorker();
  const id = ++lastId;
  const reply = new Promise<string>((resolve, reject) => waiting.set(id, { resolve, reject }));
  worker.postMessage({ id, ...request } satisfies WorkerRequest);
  return reply;
}

/** Lädt die Erkennung für eine Sprache. Beim ersten Mal kommt sie aus dem Internet. */
export async function prepareRecognizer(language: Language): Promise<void> {
  await ask({ language });
}

/** Macht aus einer Aufnahme (16 kHz, eine Spur) Text. Leer, wenn niemand gesprochen hat. */
export function recognize(samples: Float32Array, language: Language): Promise<string> {
  return ask({ language, samples });
}
