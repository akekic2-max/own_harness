import { useState } from "react";
import type { Hint } from "./agent/shared";

/**
 * Speichert etwas und merkt sich, was darunter stehen soll: die Bestätigung oder der Fehler. Es läuft
 * immer nur ein Vorgang, damit ein Doppelklick nichts doppelt auslöst.
 */
export function useSubmit() {
  const [saving, setSaving] = useState(false);
  const [hint, setHint] = useState<Hint>(null);

  async function submit(save: () => Promise<unknown>, done?: string) {
    if (saving) return;
    setSaving(true);
    setHint(null);
    try {
      await save();
      if (done) setHint({ text: done, error: false });
    } catch (failure) {
      setHint({ text: (failure as Error).message, error: true });
    } finally {
      setSaving(false);
    }
  }

  return { saving, hint, setHint, submit };
}
