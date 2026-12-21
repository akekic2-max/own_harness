"use client";

import type { KnowledgeOverviewAgent } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { CheckIcon } from "../Icons";

export function BotList({ agents }: { agents: KnowledgeOverviewAgent[] }) {
  const { t } = useT();
  if (agents.length === 0) {
    return <p className="text-sm text-fg-muted">{t("knowledge.info.noBots")}</p>;
  }
  return (
    <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {agents.map((agent) => (
        <li
          key={agent.id}
          className="flex items-center gap-3 rounded-xl border border-stroke bg-pane px-3 py-2.5"
        >
          <span
            aria-hidden
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white"
            style={{ backgroundColor: agent.color }}
          >
            {agent.name.trim().slice(0, 1).toUpperCase() || "?"}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{agent.name}</span>
            <span className="block truncate text-xs text-fg-muted">
              {t("knowledge.info.botAccess")}
            </span>
          </span>
          <CheckIcon
            className="h-4 w-4 shrink-0 text-emerald-500"
            aria-label={t("knowledge.info.hasAccess")}
          />
        </li>
      ))}
    </ul>
  );
}
