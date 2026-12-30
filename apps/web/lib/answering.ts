"use client";

import { useEffect } from "react";

// Steht am Dokument, damit es auch das eigene Fenster der App lesen kann, siehe isAnswering in apps/desktop/main.js.
const MARK = "data-answering";

/** Vermerkt, ob gerade eine Antwort eintrifft. Ein Neustart nach einem Update würde sie abbrechen und wartet darauf. */
export function useAnsweringMark(answering: boolean) {
  useEffect(() => {
    document.documentElement.toggleAttribute(MARK, answering);
  }, [answering]);
}

/** Trifft gerade eine Antwort ein? */
export const isAnswering = () => document.documentElement.hasAttribute(MARK);
