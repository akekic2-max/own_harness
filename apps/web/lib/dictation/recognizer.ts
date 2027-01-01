import type { Language } from "@/lib/i18n";
import type { WorkerReply, WorkerRequest, WorkerResult, WorkerTask } from "./worker";

/**
 * Die Spracherkennung, wie der Rest der App sie sieht. Alles über TinyASR steckt dahinter, darum
 * lässt sie sich austauschen, ohne die Oberfläche anzufassen.
 */

type Waiting = { resolve: (result: WorkerResult) => void; reject: (error: Error) => void };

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
    else request?.resolve(data.result);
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
function ask(task: WorkerTask): Promise<WorkerResult> {
  worker ??= startWorker();
  const id = ++lastId;
  const reply = new Promise<WorkerResult>((resolve, reject) => waiting.set(id, { resolve, reject }));
  worker.postMessage({ id, ...task } satisfies WorkerRequest);
  return reply;
}

/** Lädt alles für eine Sprache. Beim ersten Mal kommt es aus dem Internet. */
export async function prepareRecognizer(language: Language): Promise<void> {
  await ask({ task: "prepare", language });
}

/** Nennt die gesprochene Sprache, oder `null`, wenn die Aufnahme dafür zu kurz oder zu leise ist. */
export async function detectLanguage(samples: Float32Array): Promise<Language | null> {
  return (await ask({ task: "detect", samples })) as Language | null;
}

/** Macht aus einer Aufnahme (16 kHz, eine Spur) Text. Leer, wenn niemand gesprochen hat. */
export async function recognize(samples: Float32Array, language: Language): Promise<string> {
  return (await ask({ task: "recognize", language, samples })) ?? "";
}
