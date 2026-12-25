"use client";

import { useState } from "react";
import { api, type KnowledgeChange } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { diffLines, type DiffKind } from "./diff";

const DIFF: Record<DiffKind, { sign: string; color: string }> = {
  same: { sign: " ", color: "text-fg-muted" },
  removed: { sign: "−", color: "bg-danger/10 text-danger" },
  added: { sign: "+", color: "bg-success/10 text-success" },
};

/** Quelle, Vergleich und „Rückgängig“ zu einer Änderung. Der Grund steht schon in der Zeile. */
export function ChangeDetails({
  change,
  title,
  onChanged,
}: {
  change: KnowledgeChange;
  title: string;
  onChanged: () => void;
}) {
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lines = diffLines(change.before, change.after);

  async function revert() {
    if (!window.confirm(t("knowledge.curator.revertConfirm", { path: title }))) return;
    setBusy(true);
    setError(null);
    try {
      await api.revertChange(change.id);
      onChanged();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {change.source && (
        <p className="text-xs wrap-anywhere text-fg-subtle">
          {t("knowledge.shared.source", { source: change.source })}
        </p>
      )}
      <div className="max-h-80 overflow-auto rounded-xl border border-stroke py-2 text-sm leading-relaxed">
        {lines.length === 0 && (
          <p className="px-4 text-fg-muted">{t("knowledge.curator.noLines")}</p>
        )}
        {lines.map((line, index) => (
          <div
            key={index}
            className={`flex gap-2 px-4 wrap-anywhere whitespace-pre-wrap ${DIFF[line.kind].color}`}
          >
            <span className="w-3 shrink-0 select-none">{DIFF[line.kind].sign}</span>
            <span className="min-w-0">{line.text}</span>
          </div>
        ))}
      </div>
      {!change.reverted_at && (
        <button type="button" onClick={() => void revert()} disabled={busy} className="btn-secondary">
          {busy ? t("knowledge.curator.reverting") : t("knowledge.curator.revert")}
        </button>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
