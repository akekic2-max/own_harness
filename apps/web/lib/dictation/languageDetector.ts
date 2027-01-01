import type { Language } from "@/lib/i18n";
import { LANGUAGE_DETECTOR, loadFile, MODELS, SPEECH_DETECTOR } from "./files";
import { memoryOf, startProgram, type TinyAsr } from "./program";

/** Nennt die gesprochene Sprache. `null` heißt: nicht sicher genug oder nichts gehört. */
export type LanguageDetector = (samples: Float32Array) => Language | null;

// Zur Wahl stehen nur Sprachen mit eigenem Modell. Alle anderen könnten wir nicht erkennen.
const CANDIDATES = Object.keys(MODELS).join(",");
// Bei einem kurzen „Hallo“ rät die Erkennung nur. Den Wert nutzt auch der Hersteller.
const MIN_PROBABILITY = 0.4;
// Die erste Minute reicht laut Hersteller, auch wenn vor dem Sprechen eine Pause ist.
const MAX_SAMPLES = 60 * 16_000;
// Die Antwort: erst das Kürzel der Sprache, für das 32 Bytes immer reichen, dann die Sicherheit.
const LANGUAGE_SIZE = 32;
const ANSWER_SIZE = LANGUAGE_SIZE + Float32Array.BYTES_PER_ELEMENT;

/** Startet die Erkennung der Sprache. Sie braucht nur etwa 4 MB und hört nur auf Gesprochenes. */
export async function startLanguageDetector(): Promise<LanguageDetector> {
  const [asr, speechDetector, model] = await Promise.all([
    startProgram(),
    loadFile(SPEECH_DETECTOR),
    loadFile(LANGUAGE_DETECTOR),
  ]);
  const { withBytes } = memoryOf(asr);

  const modelId = withBytes(model, (modelAt) => asr.tinylid_load(modelAt, model.length));
  const failed = withBytes(speechDetector, (detectorAt) =>
    asr.tinylid_set_vad(modelId, detectorAt, speechDetector.length),
  );
  // Ohne Modell meldet auch der zweite Aufruf einen Fehler, darum reicht eine Prüfung.
  if (failed) throw new Error("Die Erkennung der Sprache startet nicht.");
  return (samples) => detect(asr, modelId, samples.subarray(0, MAX_SAMPLES));
}

/** Fragt nach der Sprache einer Aufnahme und verwirft geratene Antworten. */
function detect(asr: TinyAsr, modelId: number, samples: Float32Array): Language | null {
  const { withBytes, withText, withSamples, readText, readNumber } = memoryOf(asr);
  const ask = (samplesAt: number, candidatesAt: number, answerAt: number) =>
    asr.tinylid_detect(
      modelId,
      samplesAt,
      samples.length,
      candidatesAt,
      answerAt,
      LANGUAGE_SIZE,
      answerAt + LANGUAGE_SIZE,
    );

  return withBytes(new Uint8Array(ANSWER_SIZE), (answerAt) => {
    const found = withSamples(samples, (samplesAt) =>
      withText(CANDIDATES, (candidatesAt) => ask(samplesAt, candidatesAt, answerAt)),
    );
    const sure = found === 1 && readNumber(answerAt + LANGUAGE_SIZE) >= MIN_PROBABILITY;
    return sure ? (readText(answerAt) as Language) : null;
  });
}
