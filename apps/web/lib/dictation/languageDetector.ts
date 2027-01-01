import type { Language } from "@/lib/i18n";
import { LANGUAGE_DETECTOR, loadFile, MODELS, SPEECH_DETECTOR } from "./files";
import { memoryOf, startProgram } from "./program";

/** Nennt die gesprochene Sprache. `null` heißt: nicht sicher genug oder nichts gehört. */
export type LanguageDetector = (samples: Float32Array) => Language | null;

// Zur Wahl stehen nur Sprachen mit eigenem Modell. Alle anderen könnten wir nicht erkennen.
const CANDIDATES = Object.keys(MODELS).join(",");
// Bei einem kurzen „Hallo“ rät die Erkennung nur. Den Wert nutzt auch der Hersteller.
const MIN_PROBABILITY = 0.4;
// So viel reicht für ein sicheres Urteil: 30 Sekunden bei 16 kHz.
const MAX_SAMPLES = 30 * 16_000;
const LANGUAGE_SIZE = 32;
const PROBABILITY_SIZE = 4;

/** Startet die Erkennung der Sprache. Sie braucht nur etwa 4 MB und hört nur auf Gesprochenes. */
export async function startLanguageDetector(): Promise<LanguageDetector> {
  const [asr, speechDetector, model] = await Promise.all([
    startProgram(),
    loadFile(SPEECH_DETECTOR),
    loadFile(LANGUAGE_DETECTOR),
  ]);
  const { withBytes, withText, withSamples, readText, readNumber } = memoryOf(asr);

  const loaded = withBytes(model, (modelAt) => asr.tinylid_load(modelAt, model.length));
  const failed = withBytes(speechDetector, (detectorAt) =>
    asr.tinylid_set_vad(loaded, detectorAt, speechDetector.length),
  );
  if (!loaded || failed) throw new Error("Die Erkennung der Sprache startet nicht.");

  return (recording) => {
    const samples = recording.subarray(0, MAX_SAMPLES);
    return withSamples(samples, (samplesAt) =>
      withText(CANDIDATES, (candidatesAt) =>
        withBytes(new Uint8Array(LANGUAGE_SIZE), (languageAt) =>
          withBytes(new Uint8Array(PROBABILITY_SIZE), (probabilityAt) => {
            const found = asr.tinylid_detect(
              loaded,
              samplesAt,
              samples.length,
              candidatesAt,
              languageAt,
              LANGUAGE_SIZE,
              probabilityAt,
            );
            const sure = found === 1 && readNumber(probabilityAt) >= MIN_PROBABILITY;
            return sure ? (readText(languageAt) as Language) : null;
          }),
        ),
      ),
    );
  };
}
