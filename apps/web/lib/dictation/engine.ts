import type { Language } from "@/lib/i18n";
import { loadFile, MODELS, SPEECH_DETECTOR } from "./files";
import { ERROR_SIZE, memoryOf, startProgram, type TinyAsr } from "./program";

/** `join` steht an Teilen, die ohne Leerzeichen an das Wort davor gehören. */
type Word = { text: string; join?: boolean };

export type Engine = (samples: Float32Array) => string;

// 0 heißt: die Genauigkeit, die der Hersteller empfiehlt.
const DEFAULT_BEAM = 0;

/** Startet TinyASR für eine Sprache. Das Ergebnis macht aus Ton (16 kHz, eine Spur) Text. */
export async function startEngine(language: Language): Promise<Engine> {
  const [asr, detector, model] = await Promise.all([
    startProgram(),
    loadFile(SPEECH_DETECTOR),
    loadFile(MODELS[language]),
  ]);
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
  const { withText, withSamples, readText, orThrow } = memoryOf(asr);
  const file = withText(language, (languageAt) =>
    orThrow((error) => asr.tinyasr_file_new(models, languageAt, DEFAULT_BEAM, error, ERROR_SIZE)),
  );
  withSamples(samples, (samplesAt) => asr.tinyasr_file_push(file, samplesAt, samples.length));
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
