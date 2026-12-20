"use client";

import type { KnowledgeOverviewAgent, KnowledgeOverviewMemory } from "@/lib/api";
import { CheckIcon } from "../Icons";
import { formatDate, formatNumber } from "./shared";

export function MemoryList({ memories }: { memories: KnowledgeOverviewMemory[] }) {
  if (memories.length === 0) {
    return <p className="text-sm text-fg-muted">Noch nichts über Personen gelernt.</p>;
  }
  return (
    <ul className="divide-y divide-stroke">
      {memories.map((memory) => (
        <li key={memory.owner} className="flex items-center gap-3 py-2 first:pt-0 last:pb-0">
          <span
            aria-hidden
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-active text-xs font-semibold"
          >
            {memory.owner.slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{memory.owner}</p>
            <p className="text-xs text-fg-muted">
              {formatNumber(memory.entries)} {memory.entries === 1 ? "Eintrag" : "Einträge"} ·{" "}
              {formatDate(memory.updated_at)}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function BotList({ agents }: { agents: KnowledgeOverviewAgent[] }) {
  if (agents.length === 0) {
    return <p className="text-sm text-fg-muted">Noch keine Bots.</p>;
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
              Regeln · Marke · Dokumente
            </span>
          </span>
          <CheckIcon className="h-4 w-4 shrink-0 text-emerald-500" aria-label="hat Zugriff" />
        </li>
      ))}
    </ul>
  );
}
