"use client";

import { useState } from "react";
import { useT } from "@/lib/i18n";
import { TextField } from "./BrandFields";
import { useSave } from "./useSave";

/** So viel nimmt das Backend für alle Regeln zusammen an, samt Überschrift der Datei. */
const MAX_LENGTH = 49_800;

/** Edits all rules as one text. */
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
  const { saving, error, run } = useSave();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void run(() => onSave(text));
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
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </form>
  );
}
