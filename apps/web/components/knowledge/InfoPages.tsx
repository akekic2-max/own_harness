"use client";

import type { KnowledgeOverview } from "@/lib/api";
import { ErrorCard, formatNumber } from "./shared";
import { BotList, MemoryList } from "./PeopleLists";

type InfoPageProps = {
  overview: KnowledgeOverview | null;
  error: string | null;
  onRetry: () => void;
};

function InfoLoading() {
  return (
    <div className="animate-pulse space-y-3 rounded-2xl border border-stroke bg-card p-4" role="status" aria-label="Lädt">
      <div className="h-4 w-32 rounded bg-hover" />
      <div className="h-3 w-3/4 rounded bg-hover" />
      <div className="h-3 w-2/3 rounded bg-hover" />
    </div>
  );
}

export function LearnedPage({ overview, error, onRetry }: InfoPageProps) {
  if (error) {
    return (
      <ErrorCard onRetry={onRetry}>
        Die Übersicht konnte nicht geladen werden. {error}
      </ErrorCard>
    );
  }
  if (!overview) return <InfoLoading />;

  return (
    <div>
      <div className="mb-4 flex items-center gap-2">
        <h2 className="text-xl font-semibold">Gelernt über Personen</h2>
        <span className="text-sm tabular-nums text-fg-muted">
          {formatNumber(overview.memories.length)}
        </span>
      </div>
      <div className="rounded-2xl border border-stroke bg-card p-4">
        <p className="text-xs text-fg-muted">
          Was Bots über einzelne Teammitglieder gelernt haben.
        </p>
        <div className="mt-3">
          <MemoryList memories={overview.memories} />
        </div>
      </div>
    </div>
  );
}

export function BotsPage({ overview, error, onRetry }: InfoPageProps) {
  if (error) {
    return (
      <ErrorCard onRetry={onRetry}>
        Die Übersicht konnte nicht geladen werden. {error}
      </ErrorCard>
    );
  }
  if (!overview) return <InfoLoading />;

  const { agents } = overview;
  return (
    <div>
      <div className="mb-4 flex items-center gap-2">
        <h2 className="text-xl font-semibold">
          Gilt für {agents.length === 1 ? "1 Bot" : `alle ${agents.length} Bots`}
        </h2>
      </div>
      <div className="rounded-2xl border border-stroke bg-card p-4">
        <p className="text-xs text-fg-muted">
          Jeder Bot liest Regeln und Markenprofil bei jedem Gespräch und durchsucht die
          Dokumente bei Bedarf.
        </p>
        <div className="mt-3">
          <BotList agents={agents} />
        </div>
      </div>
    </div>
  );
}
