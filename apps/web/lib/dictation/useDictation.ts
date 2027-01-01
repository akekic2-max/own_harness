"use client";

import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import { useT } from "@/lib/i18n";
import { expectedLanguage, rememberLanguage } from "./lastLanguage";
import { startRecording, type Recording } from "./microphone";
import { detectLanguage, prepareRecognizer, recognize } from "./recognizer";

/** Wo ein Diktat gerade steht. `asking` heißt: Der Browser fragt noch nach dem Mikrofon. */
export type DictationStatus = "idle" | "asking" | "recording" | "loading" | "recognizing";

/**
 * Diktieren in ein Eingabefeld. Der Text kommt hinter das, was schon dasteht, und wird nicht
 * gesendet, damit man ihn vorher lesen kann.
 */
export function useDictation(
  setText: Dispatch<SetStateAction<string>>,
  input: RefObject<HTMLTextAreaElement | null>,
) {
  const { t, language } = useT();
  const [status, setStatus] = useState<DictationStatus>("idle");
  const [problem, setProblem] = useState<string | null>(null);
  const recording = useRef<Recording | null>(null);
  const shown = useRef(true);

  // Verschwindet das Eingabefeld, darf das Mikrofon nicht weiter zuhören.
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
      recording.current?.cancel();
    };
  }, []);

  // Bei den häufigen Gründen hilft ein genauer Satz, der Rest steht in der Konsole.
  function explain(error: Error): string {
    if (error.name === "NotAllowedError") return t("chat.dictate.blocked");
    if (error.name === "NotFoundError") return t("chat.dictate.noMicrophone");
    console.error("Diktat:", error);
    return t("chat.dictate.failed");
  }

  // Geladen wird schon während des Sprechens. Klappt das nicht, endet die Aufnahme sofort, damit
  // niemand umsonst weiterspricht.
  async function start() {
    setStatus("asking");
    const started = await startRecording();
    if (!shown.current) return started.cancel();
    recording.current = started;
    setStatus("recording");
    try {
      await prepareRecognizer(expectedLanguage(language));
    } catch (error) {
      if (recording.current !== started) return;
      recording.current = null;
      started.cancel();
      throw error;
    }
  }

  // Es zählt, was gesprochen wurde, nicht die Sprache der Oberfläche. Das Laden ist ein eigener
  // Schritt, damit der Hinweis sagt, was gerade dauert.
  async function finish(running: Recording) {
    recording.current = null;
    setStatus("loading");
    const samples = await running.stop();
    const detected = await detectLanguage(samples);
    const spokenLanguage = detected ?? expectedLanguage(language);
    await prepareRecognizer(spokenLanguage);
    // Erst merken, wenn sie geladen ist. Sonst scheitert ohne Internet jedes weitere Diktat.
    if (detected) rememberLanguage(detected);
    setStatus("recognizing");
    const spoken = await recognize(samples, spokenLanguage);
    setStatus("idle");
    if (!spoken) return setProblem(t("chat.dictate.nothing"));
    setText((typed) => (typed.trim() ? `${typed.trimEnd()} ${spoken}` : spoken));
    input.current?.focus();
  }

  /** Startet das Diktat oder beendet es. */
  async function toggle() {
    setProblem(null);
    try {
      await (recording.current ? finish(recording.current) : start());
    } catch (error) {
      setStatus("idle");
      setProblem(explain(error as Error));
    }
  }

  const notices: Record<DictationStatus, string | null> = {
    idle: problem,
    asking: null,
    recording: t("chat.dictate.recording"),
    loading: t("chat.dictate.loading"),
    recognizing: t("chat.dictate.recognizing"),
  };

  return { status, toggle, notice: notices[status] };
}
