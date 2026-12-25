"use client";

import { useState } from "react";
import { api, type FachwissenEntry, type KnowledgeChange } from "@/lib/api";
import { useT, type MessageKey } from "@/lib/i18n";
import { formatGoalRelative } from "../goals/format";
import { diffLines, type DiffKind } from "./diff";
import { LearnedRow, LearnedSection } from "./LearnedList";
import { useLoaded } from "./useLoaded";

const ACTIONS: Record<KnowledgeChange["action"], { label: MessageKey; color: string }> = {
  created: { label: "knowledge.curator.action.created", color: "text-success" },
  updated: { label: "knowledge.curator.action.updated", color: "text-fg" },
  deleted: { label: "knowledge.curator.action.deleted", color: "text-danger" },
};

const DIFF: Record<DiffKind, { sign: string; color: string }> = {
  same: { sign: " ", color: "text-fg-muted" },
  removed: { sign: "−", color: "bg-danger/10 text-danger" },
  added: { sign: "+", color: "bg-success/10 text-success" },
};

const loadChanges = () => api.knowledgeChanges(100);

/** What changed in the shared knowledge and why, the latest first. */
export function ChangesSection({
  topics,
  version,
  onChanged,
}: {
  topics: FachwissenEntry[];
  version: number;
  onChanged: () => void;
}) {
  const { t, locale } = useT();
  const changes = useLoaded(loadChanges, version);

  // Dateinamen sagen wenig. Der Titel steht im Thema oder, wenn es gelöscht ist, in der alten Fassung.
  function titleOf(change: KnowledgeChange): string {
    if (change.path.endsWith("organization_memory.md")) return t("knowledge.rules.title");
    const heading = /^# (.+)$/m.exec(change.after ?? change.before ?? "")?.[1];
    return topics.find((topic) => topic.path === change.path)?.title ?? heading ?? change.path;
  }

  return (
    <LearnedSection
      title={t("knowledge.curator.changes")}
      items={changes.data}
      error={changes.error && t("knowledge.curator.changesError", { error: changes.error })}
      onRetry={changes.retry}
      empty={t("knowledge.curator.noChanges")}
      firstRows={3}
    >
      {(change) => {
        const action = ACTIONS[change.action];
        return (
          <LearnedRow
            key={change.id}
            title={titleOf(change)}
            line={
              change.reverted_at ? (
                t("knowledge.curator.reverted")
              ) : (
                <>
                  <span className={`font-medium ${action.color}`}>{t(action.label)}</span> · {change.reason}
                </>
              )
            }
            meta={formatGoalRelative(change.created_at, locale)}
          >
            {() => <Change change={change} title={titleOf(change)} onChanged={onChanged} />}
          </LearnedRow>
        );
      }}
    </LearnedSection>
  );
}

/** Grund, Vergleich und „Rückgängig“ zu einer Änderung. */
function Change({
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
      <div className="max-w-[46rem]">
        <p className="leading-relaxed wrap-anywhere">{change.reason}</p>
        {change.source && (
          <p className="text-xs wrap-anywhere text-fg-subtle">
            {t("knowledge.shared.source", { source: change.source })}
          </p>
        )}
      </div>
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
