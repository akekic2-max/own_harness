"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api, type Agent, type DashboardGoal } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { ChevronIcon, PlusIcon } from "../Icons";
import { GoalDetail } from "./GoalDetail";
import { GoalsBoard, GoalsCalm, goalsSummary } from "../prototype/GoalsDraft";
import { showsVariantB } from "../ui";
import { GoalList } from "./GoalList";
import { NewGoal } from "./NewGoal";
import { StatusLine } from "./StatusLine";

const POLL_WHILE_WORKING_MS = 3000;

type Page = { kind: "list" } | { kind: "new" } | { kind: "goal"; agentId: string; slug: string };

/**
 * Goals of the given bots: overview, one goal and creating a goal.
 * The goals window shows all bots, the agent window only its own bot.
 */
export function GoalsView({
  agents,
  title,
  onWaitingCount,
}: {
  agents: Agent[];
  title?: string;
  onWaitingCount?: (count: number) => void;
}) {
  const { t, language } = useT();
  const [all, setAll] = useState<DashboardGoal[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState<Page>({ kind: "list" });

  // `language` gehört dazu, weil das Backend einzelne Texte übersetzt liefert.
  const load = useCallback(async () => {
    try {
      setAll(await api.allGoals());
      setError(null);
    } catch (failure) {
      setError((failure as Error).message);
    }
  }, [language]);

  useEffect(() => {
    void load();
  }, [load]);

  const goals = useMemo(
    () => all?.filter((goal) => agents.some((agent) => agent.id === goal.agent_id)) ?? null,
    [all, agents],
  );

  // Solange ein Bot arbeitet, wird regelmäßig nachgesehen, damit das Ergebnis von selbst erscheint.
  const working = goals?.some((goal) => goal.working) ?? false;
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(() => void load(), POLL_WHILE_WORKING_MS);
    return () => clearInterval(timer);
  }, [working, load]);

  useEffect(() => {
    if (goals) onWaitingCount?.(goals.filter((goal) => goal.waiting).length);
  }, [goals, onWaitingCount]);

  const problem = error && (
    <div role="alert" className="mb-4 text-sm text-danger">
      <p>{t("goals.error", { error })}</p>
      <button type="button" onClick={() => void load()} className="mt-1 text-fg-muted hover:text-fg">
        {t("goals.retry")}
      </button>
    </div>
  );
  if (!goals) return problem || <StatusLine text={t("goals.loading")} />;

  if (page.kind === "new") {
    return (
      <NewGoal
        agents={agents}
        onCancel={() => setPage({ kind: "list" })}
        onCreated={async (agentId, slug) => {
          await load();
          setPage({ kind: "goal", agentId, slug });
        }}
      />
    );
  }

  if (page.kind === "goal") {
    const goal = goals.find((item) => item.agent_id === page.agentId && item.slug === page.slug);
    return (
      <>
        <button
          type="button"
          onClick={() => setPage({ kind: "list" })}
          className="-ml-2 mb-5 inline-flex h-8 items-center gap-1 rounded-lg pr-3 pl-1.5 text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg"
        >
          <ChevronIcon className="h-4 w-4 rotate-90" />
          {t("goals.detail.back")}
        </button>
        {problem}
        {goal ? (
          <GoalDetail
            goal={goal}
            agent={agents.find((agent) => agent.id === goal.agent_id)}
            onChanged={load}
            onDeleted={() => setPage({ kind: "list" })}
          />
        ) : (
          <p className="text-sm text-fg-muted">{t("goals.detail.missing")}</p>
        )}
      </>
    );
  }

  // Das Bot-Fenster und die leere Übersicht behalten die einfache Liste.
  const Overview =
    !title || goals.length === 0 ? GoalList : showsVariantB() ? GoalsBoard : GoalsCalm;
  return (
    <>
      <header className="mb-8 flex items-start justify-between gap-4">
        {title ? (
          <div>
            <h1 className="text-3xl leading-tight font-semibold">{title}</h1>
            <p className="mt-1 text-sm text-fg-muted">{goalsSummary(goals)}</p>
          </div>
        ) : (
          <span />
        )}
        <button
          type="button"
          onClick={() => setPage({ kind: "new" })}
          className="btn-primary inline-flex items-center gap-1.5"
        >
          <PlusIcon className="h-4 w-4" />
          {t("goals.new.button")}
        </button>
      </header>
      {problem}
      <Overview
        goals={goals}
        agents={agents}
        onOpen={(goal) => setPage({ kind: "goal", agentId: goal.agent_id, slug: goal.slug })}
      />
    </>
  );
}
