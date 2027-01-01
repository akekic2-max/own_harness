"use client";

import { useState } from "react";
import { useT } from "@/lib/i18n";
import { onEscape } from "@/lib/onEscape";
import { TextField } from "./BrandFields";
import { StatusText } from "../StatusText";
import { useSubmit } from "../useSubmit";

/** So viel nimmt das Backend für alle Regeln zusammen an, samt Überschrift der Datei. */
const MAX_LENGTH = 50_000 - 200;

/** Alle Regeln als ein Text. */
export function RulesForm({
  initial,
  onSave,
  onClose,
}: {
  initial: string;
  onSave: (text: string) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useT();
  const [text, setText] = useState(initial);
  const { saving, hint, submit } = useSubmit();
  return (
    <form
      // Beim Speichern bleibt das Formular offen, damit bei einem Fehler der Text noch da ist.
      onKeyDown={onEscape(() => !saving && onClose())}
      onSubmit={(event) => {
        event.preventDefault();
        void submit(() => onSave(text));
      }}
      className="space-y-4"
    >
      <TextField
        label={t("knowledge.rules.title")}
        hideLabel
        value={text}
        maxLength={MAX_LENGTH}
        onChange={setText}
      />
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={saving} className="btn-primary">
          {saving ? t("knowledge.shared.saving") : t("knowledge.shared.save")}
        </button>
        <button type="button" onClick={onClose} disabled={saving} className="btn-secondary">
          {t("knowledge.shared.cancel")}
        </button>
      </div>
      <StatusText hint={hint} />
    </form>
  );
}
