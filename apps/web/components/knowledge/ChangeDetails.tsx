"use client";

import type { KnowledgeChange } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { diffLines, type DiffKind } from "./diff";
import { SourceLine } from "./Entry";
import { RevertButton } from "./RevertButton";

const DIFF: Record<DiffKind, { sign: string; color: string }> = {
  same: { sign: " ", color: "text-fg-muted" },
  removed: { sign: "−", color: "bg-danger/10 text-danger" },
  added: { sign: "+", color: "bg-success/10 text-success" },
};

/** Quelle und Vergleich zu einer Änderung. Der Grund steht schon in der Zeile. */
export function ChangeDetails({
  change,
  title,
  canRevert,
  onChanged,
}: {
  change: KnowledgeChange;
  title: string;
  /** Die letzte Änderung hat ihren Knopf schon in der Zeile darüber. */
  canRevert: boolean;
  onChanged: () => void;
}) {
  const { t } = useT();
  const lines = diffLines(change.before, change.after);

  return (
    <div className="space-y-3">
      {change.source && <SourceLine source={change.source} />}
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
      {canRevert && !change.reverted_at && (
        <RevertButton change={change} title={title} onChanged={onChanged} />
      )}
    </div>
  );
}
