"use client";

import type { KnowledgeOverview } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { ErrorCard } from "./shared";
import { BotList } from "./PeopleLists";

type InfoPageProps = {
  overview: KnowledgeOverview | null;
  error: string | null;
  onRetry: () => void;
};

function InfoLoading() {
  const { t } = useT();
  return (
    <div
      className="animate-pulse space-y-3 rounded-2xl border border-stroke bg-card p-4"
      role="status"
      aria-label={t("knowledge.shared.loadingAria")}
    >
      <div className="h-4 w-32 rounded bg-hover" />
      <div className="h-3 w-3/4 rounded bg-hover" />
      <div className="h-3 w-2/3 rounded bg-hover" />
    </div>
  );
}

export function BotsPage({ overview, error, onRetry }: InfoPageProps) {
  const { t } = useT();
  if (error) {
    return (
      <ErrorCard onRetry={onRetry}>
        {t("knowledge.info.overviewError", { error })}
      </ErrorCard>
    );
  }
  if (!overview) return <InfoLoading />;

  const { agents } = overview;
  return (
    <div>
      <div className="mb-4 flex items-center gap-2">
        <h2 className="text-xl font-semibold">
          {agents.length === 1
            ? t("knowledge.info.applies.one")
            : t("knowledge.info.applies.other", { count: agents.length })}
        </h2>
      </div>
      <div className="rounded-2xl border border-stroke bg-card p-4">
        <p className="text-xs text-fg-muted">{t("knowledge.info.description")}</p>
        <div className="mt-3">
          <BotList agents={agents} />
        </div>
      </div>
    </div>
  );
}
