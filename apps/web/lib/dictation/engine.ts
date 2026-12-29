import type { Language } from "@/lib/i18n";
import { loadFile, MODELS, PROGRAM, SPEECH_DETECTOR } from "./files";

/** Die Funktionen von TinyASR, die hier gebraucht werden. Beschrieben in dessen `tinyasr.h`. */
type TinyAsr = {
  memory: WebAssembly.Memory;
  tinyasr_alloc(size: number): number;
  tinyasr_dealloc(pointer: number, size: number): void;
  tinyasr_load(
    model: number,
    modelSize: number,
    detector: number,
    detectorSize: number,
    error: number,
    errorSize: number,
  ): number;
  tinyasr_file_new(
    models: number,
    language: number,
    beam: number,
    error: number,
    errorSize: number,
  ): number;
  tinyasr_file_push(file: number, samples: number, count: number): void;
  tinyasr_file_finish(file: number): void;
  tinyasr_file_next(file: number): number;
  tinyasr_file_free(file: number): void;
};

/** `join` steht an Teilen, die ohne Leerzeichen an das Wort davor gehören. */
type Word = { text: string; join?: boolean };

export type Engine = (samples: Float32Array) => string;

const ERROR_SIZE = 256;
// 0 heißt: die Genauigkeit, die der Hersteller empfiehlt.
const DEFAULT_BEAM = 0;

/** Tauscht Daten mit TinyASR aus. Das Programm kennt nur Adressen in seinem eigenen Speicher. */
function memoryOf(asr: TinyAsr) {
  // Der Speicher kann bei jedem Aufruf wachsen, darum wird er immer frisch gelesen.
  const memory = () => new Uint8Array(asr.memory.buffer);

  // Legt Daten nur für die Dauer eines Aufrufs in den Speicher.
  function withBytes<T>(bytes: Uint8Array, use: (address: number) => T): T {
    const address = asr.tinyasr_alloc(bytes.length);
    memory().set(bytes, address);
    try {
      return use(address);
    } finally {
      asr.tinyasr_dealloc(address, bytes.length);
    }
  }

  // Texte enden in TinyASR mit einer Null.
  function readText(address: number): string {
    const bytes = memory();
    return new TextDecoder().decode(bytes.slice(address, bytes.indexOf(0, address)));
  }

  // Ruft etwas auf, das bei einem Fehler 0 liefert und den Grund in einen Puffer schreibt.
  function orThrow(call: (error: number) => number): number {
    return withBytes(new Uint8Array(ERROR_SIZE), (error) => {
      const result = call(error);
      if (!result) throw new Error(readText(error));
      return result;
    });
  }

  return { withBytes, readText, orThrow };
}

/** Startet TinyASR für eine Sprache. Das Ergebnis macht aus Ton (16 kHz, eine Spur) Text. */
export async function startEngine(language: Language): Promise<Engine> {
  const [program, detector, model] = await Promise.all(
    [PROGRAM, SPEECH_DETECTOR, MODELS[language]].map(loadFile),
  );
  const { instance } = await WebAssembly.instantiate(program as BufferSource, {
    env: { now: () => performance.now() / 1000 },
  });
  const asr = instance.exports as unknown as TinyAsr;
  const { withBytes, orThrow } = memoryOf(asr);

  const models = withBytes(model, (modelAt) =>
    withBytes(detector, (detectorAt) =>
      orThrow((error) =>
        asr.tinyasr_load(modelAt, model.length, detectorAt, detector.length, error, ERROR_SIZE),
      ),
    ),
  );
  return (samples) => transcribe(asr, models, language, samples);
}

/** Gibt eine ganze Aufnahme hinein und sammelt den Text ein. */
function transcribe(asr: TinyAsr, models: number, language: Language, samples: Float32Array) {
  const { withBytes, readText, orThrow } = memoryOf(asr);
  const file = withBytes(new TextEncoder().encode(`${language}\0`), (languageAt) =>
    orThrow((error) => asr.tinyasr_file_new(models, languageAt, DEFAULT_BEAM, error, ERROR_SIZE)),
  );
  withBytes(new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength), (samplesAt) =>
    asr.tinyasr_file_push(file, samplesAt, samples.length),
  );
  asr.tinyasr_file_finish(file);

  // Das Ergebnis kommt in Stücken, bis keines mehr übrig ist.
  let text = "";
  let piece = asr.tinyasr_file_next(file);
  while (piece) {
    for (const word of JSON.parse(readText(piece)) as Word[]) {
      text += word.join ? word.text : ` ${word.text}`;
    }
    piece = asr.tinyasr_file_next(file);
  }
  asr.tinyasr_file_free(file);
  return text.trim();
}
