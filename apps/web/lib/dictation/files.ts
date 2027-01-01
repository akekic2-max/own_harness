import type { Language } from "@/lib/i18n";

/**
 * Programm und Sprachmodelle von TinyASR (Apache 2.0). Sie kommen beim ersten Diktat aus dem
 * Repository des Herstellers und liegen danach im Browser. So bleibt die Installation klein.
 */

// Ein fester Stand, damit sich nichts unbemerkt ändert.
const SOURCE =
  "https://raw.githubusercontent.com/dkaraush/tinyasr/c2e03f26442ab2e4b9e14c3919a85eede2f86d84";

/** Eine Datei mit ihrer Prüfsumme. Der Browser lehnt sie ab, wenn der Inhalt nicht dazu passt. */
type RemoteFile = { path: string; integrity: string };

export const PROGRAM: RemoteFile = {
  path: "web/tinyasr.wasm",
  integrity: "sha256-/q9nT4W2b/gCQzl/PBDxA9Xu+S/64ndJBgHqRa8usOc=",
};

/** Erkennt, wo in der Aufnahme gesprochen wird (Silero VAD, MIT). */
export const SPEECH_DETECTOR: RemoteFile = {
  path: "models/silero_vad.onnx.gz",
  integrity: "sha256-T0/QlPfQWoUtA3xcGQyR/SwLhwR/T3iNpjrXMi5/vBM=",
};

/** Erkennt, welche Sprache gesprochen wird. */
export const LANGUAGE_DETECTOR: RemoteFile = {
  path: "models/tinylid.bin.gz",
  integrity: "sha256-PFqE6O8hyCRfB6n+Hz6iwL8TZrKi237MJmaNSR7Pjnk=",
};

/** Ein Modell je Sprache, in der man diktieren kann. */
export const MODELS: Record<Language, RemoteFile> = {
  de: {
    path: "models/fr-de.tzf.gz",
    integrity: "sha256-utgkUDriJQq6uQBONuhjdG5UAgngEgCiKUMU4YWmsiY=",
  },
  en: {
    path: "models/en-ru-uk.tzf.gz",
    integrity: "sha256-UhXU5skLnBGfEmeGLYODO6W26pwoxd9Ovv5CZeJvL1M=",
  },
};

/** Liefert den Inhalt einer Datei, entpackt. Geladen wird sie nur beim ersten Mal. */
export async function loadFile({ path, integrity }: RemoteFile): Promise<Uint8Array> {
  const url = `${SOURCE}/${path}`;
  const cache = await caches.open("tinyasr");
  let response = await cache.match(url);
  if (!response) {
    response = await fetch(url, { integrity });
    if (!response.ok) throw new Error(`${path}: ${response.status}`);
    await cache.put(url, response.clone());
  }
  const body = path.endsWith(".gz")
    ? response.body!.pipeThrough(new DecompressionStream("gzip"))
    : response.body;
  return new Uint8Array(await new Response(body).arrayBuffer());
}
