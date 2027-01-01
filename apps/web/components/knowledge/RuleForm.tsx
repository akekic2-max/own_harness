"use client";

import { useState } from "react";
import { useT } from "@/lib/i18n";
import { formField } from "../ui";
import { useSave } from "./useSave";

/** Writes one rule: a new one, or the one in this line. */
export function RuleForm({
  initial,
  onSave,
  onDelete,
  onClose,
}: {
  initial: string;
  onSave: (rule: string) => Promise<void>;
  /** Fehlt bei einer neuen Regel. */
  onDelete?: () => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useT();
  const [rule, setRule] = useState(initial);
  const { saving, error, run } = useSave();
  const save = () => rule.trim() && run(() => onSave(rule.trim()));

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      className="space-y-3"
    >
      <textarea
        autoFocus
        value={rule}
        // Jede Regel ist eine Zeile der Datei, darum gibt es hier keine Umbrüche.
        onChange={(event) => setRule(event.target.value.replace(/\n/g, " "))}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          void save();
        }}
        rows={1}
        maxLength={1000}
        placeholder={t("knowledge.rules.tip")}
        aria-label={t("knowledge.rules.one")}
        className={`field-sizing-content block resize-none ${formField}`}
      />
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={saving || !rule.trim()} className="btn-primary">
          {saving ? t("knowledge.shared.saving") : t("knowledge.shared.save")}
        </button>
        <button type="button" onClick={onClose} disabled={saving} className="btn-secondary">
          {t("knowledge.shared.cancel")}
        </button>
        {onDelete && (
          <button
            type="button"
            onClick={() => void run(onDelete)}
            disabled={saving}
            className="btn-quiet ml-auto text-danger!"
          >
            {t("knowledge.documents.delete")}
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </form>
  );
}
