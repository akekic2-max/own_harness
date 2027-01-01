"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api, type Agent, type DashboardGoal } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { BackButton } from "../BackButton";
import { PlusIcon } from "../Icons";
import { GoalDetail } from "./GoalDetail";
import { GoalList } from "./GoalList";
import { GoalsSummary } from "./GoalsSummary";
import { needsPerson } from "./groups";
import { NewGoal } from "./NewGoal";
import { StatusLine } from "./StatusLine";

const POLL_WHILE_WORKING_MS = 3000;
// Bots fangen auch von selbst an, und andere Personen stimmen zu. Das soll ohne Neuladen erscheinen.
const POLL_QUIET_MS = 20_000;

type Page = { kind: "list" } | { kind: "new" } | { kind: "goal"; slug: string };

/**
 * Goals of the company: overview, one goal and creating a goal.
 * The goals window shows all of them, the agent window only those of its bot.
 */
export function GoalsView({
  agents,
  only,
  openSlug,
  title,
  onWaiting,
}: {
  /** The bots a new goal can start with. */
  agents: Agent[];
  /** Show only the goals this bot works on. */
  only?: string;
  /** Start with this goal instead of the overview. */
  openSlug?: string;
  title?: string;
  /** Reports which bot each waiting goal belongs to, one entry per goal. */
  onWaiting?: (agentIds: string[]) => void;
}) {
  const { t, language } = useT();
  const [all, setAll] = useState<DashboardGoal[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState<Page>(
    openSlug ? { kind: "goal", slug: openSlug } : { kind: "list" },
  );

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
    () => all?.filter((goal) => !only || goal.team.some((bot) => bot.id === only)) ?? null,
    [all, only],
  );

  // Solange ein Bot arbeitet, wird öfter nachgesehen, damit das Ergebnis gleich erscheint.
  const working = goals?.some((goal) => goal.working) ?? false;
  useEffect(() => {
    const pause = working ? POLL_WHILE_WORKING_MS : POLL_QUIET_MS;
    const timer = setInterval(() => void load(), pause);
    return () => clearInterval(timer);
  }, [working, load]);

  useEffect(() => {
    if (goals) onWaiting?.(goals.filter(needsPerson).map((goal) => goal.agent_id));
  }, [goals, onWaiting]);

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
        onCreated={async (slug) => {
          await load();
          setPage({ kind: "goal", slug });
        }}
      />
    );
  }

  if (page.kind === "goal") {
    const goal = goals.find((item) => item.slug === page.slug);
    return (
      <>
        <BackButton onClick={() => setPage({ kind: "list" })} className="mb-5">
          {t("goals.detail.back")}
        </BackButton>
        {problem}
        {goal ? (
          <GoalDetail
            goal={goal}
            onChanged={load}
            onDeleted={() => setPage({ kind: "list" })}
          />
        ) : (
          <p className="text-sm text-fg-muted">{t("goals.detail.missing")}</p>
        )}
      </>
    );
  }

  return (
    <>
      <header className="mb-8 flex items-start justify-between gap-4">
        {title ? (
          <div>
            <h1 className="text-3xl leading-tight font-bold">{title}</h1>
            <GoalsSummary goals={goals} />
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
      <GoalList
        goals={goals}
        onOpen={(goal) => setPage({ kind: "goal", slug: goal.slug })}
      />
    </>
  );
}
