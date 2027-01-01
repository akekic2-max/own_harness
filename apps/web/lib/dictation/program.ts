import { loadFile, PROGRAM } from "./files";

/**
 * Die Funktionen von TinyASR, die hier gebraucht werden. Beschrieben in dessen `tinyasr.h` und
 * `tinylid.h`.
 */
export type TinyAsr = {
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
  tinylid_load(model: number, size: number): number;
  tinylid_set_vad(model: number, detector: number, size: number): number;
  tinylid_detect(
    model: number,
    samples: number,
    count: number,
    candidates: number,
    language: number,
    languageSize: number,
    probability: number,
  ): number;
};

/** Platz für eine Fehlermeldung. */
export const ERROR_SIZE = 256;

/** Startet das Programm. Jeder Start hat seinen eigenen Speicher. */
export async function startProgram(): Promise<TinyAsr> {
  const { instance } = await WebAssembly.instantiate((await loadFile(PROGRAM)) as BufferSource, {
    env: { now: () => performance.now() / 1000 },
  });
  return instance.exports as unknown as TinyAsr;
}

/** Tauscht Daten mit TinyASR aus. Das Programm kennt nur Adressen in seinem eigenen Speicher. */
export function memoryOf(asr: TinyAsr) {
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
  const withText = <T>(text: string, use: (address: number) => T): T =>
    withBytes(new TextEncoder().encode(`${text}\0`), use);

  function readText(address: number): string {
    const bytes = memory();
    return new TextDecoder().decode(bytes.slice(address, bytes.indexOf(0, address)));
  }

  // TinyASR schreibt Kommazahlen in vier Bytes.
  const readNumber = (address: number): number =>
    new DataView(asr.memory.buffer).getFloat32(address, true);

  // Ton liegt als Zahlenreihe vor, TinyASR will davon nur die Adresse.
  const withSamples = <T>(samples: Float32Array, use: (address: number) => T): T =>
    withBytes(new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength), use);

  // Ruft etwas auf, das bei einem Fehler 0 liefert und den Grund in einen Puffer schreibt.
  function orThrow(call: (error: number) => number): number {
    return withBytes(new Uint8Array(ERROR_SIZE), (error) => {
      const result = call(error);
      if (!result) throw new Error(readText(error));
      return result;
    });
  }

  return { withBytes, withText, withSamples, readText, readNumber, orThrow };
}
