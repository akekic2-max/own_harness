import { useState } from "react";

/** Speichert und merkt sich dabei, ob es noch läuft oder was schiefging. */
export function useSave() {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<void>) {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await action();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return { saving, error, run };
}
