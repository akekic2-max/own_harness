"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { LineFields, TextField } from "./BrandFields";
import { quietButton } from "./ListSection";
import { parseRules, rulesBody, rulesToBody, withBody } from "./rules";

/** So viel nimmt das Backend für alle Regeln zusammen an. */
const MAX_LENGTH = 50_000;

/** Edits the rules line by line. Text with headings or paragraphs is edited as a whole. */
export function RulesForm({
  content,
  onClose,
  onSaved,
}: {
  content: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useT();
  const [draft, setDraft] = useState<string[] | string>(() => {
    const rules = parseRules(content);
    if (!rules) return rulesBody(content);
    return rules.length > 0 ? rules : [""];
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const asList = typeof draft !== "string";
  const body = asList ? rulesToBody(draft) : draft;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await api.saveKnowledgeRules(withBody(content, body));
      onSaved();
    } catch (failure) {
      setError((failure as Error).message);
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-4">
      {asList ? (
        <>
          <p className="text-sm text-fg-subtle">{t("knowledge.rules.tip")}</p>
          <LineFields
            label={t("knowledge.rules.title")}
            hideLabel
            lines={draft}
            maxLength={1000}
            onChange={setDraft}
          />
        </>
      ) : (
        <TextField
          label={t("knowledge.rules.title")}
          hideLabel
          value={draft}
          maxLength={MAX_LENGTH - 200}
          onChange={setDraft}
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={saving} className="btn-primary">
          {saving ? t("knowledge.shared.saving") : t("knowledge.shared.save")}
        </button>
        <button type="button" onClick={onClose} disabled={saving} className="btn-secondary">
          {t("knowledge.shared.cancel")}
        </button>
        {asList && (
          <button
            type="button"
            onClick={() => setDraft(body)}
            disabled={saving}
            className={quietButton}
          >
            {t("knowledge.rules.asText")}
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
