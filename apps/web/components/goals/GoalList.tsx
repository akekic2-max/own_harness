"use client";

import type { Agent, DashboardGoal } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { EmptyHint } from "../EmptyHint";
import { ChevronIcon } from "../Icons";
import { GoalRow } from "./GoalRow";

const isClosed = (goal: DashboardGoal) =>
  goal.status === "completed" || goal.status === "abandoned";

/** All goals in three groups: needs an answer, in progress (paused ones last), closed. */
export function GoalList({
  goals,
  agents,
  onOpen,
}: {
  goals: DashboardGoal[];
  agents: Agent[];
  onOpen: (goal: DashboardGoal) => void;
}) {
  const { t } = useT();
  if (goals.length === 0) {
    return (
      <EmptyHint agent={agents[0]} title="Noch keine Ziele" text="Sag einem Bot in einem Satz, was er erreichen soll. Er arbeitet dann jeden Tag daran weiter und meldet sich hier." />
    );
  }

  const waiting = goals.filter((goal) => goal.waiting);
  const closed = goals.filter(isClosed);
  const running = goals
    .filter((goal) => !goal.waiting && !isClosed(goal))
    .sort((a, b) => Number(a.status === "paused") - Number(b.status === "paused"));

  const rows = (list: DashboardGoal[]) => (
    <ul className="stagger mt-2.5 space-y-2.5">
      {list.map((goal) => (
        <GoalRow
          key={`${goal.agent_id}:${goal.slug}`}
          goal={goal}
          agent={agents.find((agent) => agent.id === goal.agent_id)}
          showBotName={agents.length > 1}
          onOpen={() => onOpen(goal)}
        />
      ))}
    </ul>
  );

  return (
    <div className="space-y-8">
      {waiting.length > 0 && (
        <section>
          <h2 className="text-sm font-semibold text-warning">{t("goals.group.waiting")}</h2>
          {rows(waiting)}
        </section>
      )}
      <section>
        <h2 className="text-sm font-semibold text-fg-muted">{t("goals.group.running")}</h2>
        {running.length > 0 ? (
          rows(running)
        ) : (
          <p className="mt-2.5 text-sm text-fg-subtle">{t("goals.group.runningEmpty")}</p>
        )}
      </section>
      {/* Zugeklappt, damit alte Ziele nicht vom Laufenden ablenken. */}
      {closed.length > 0 && (
        <details className="group">
          <summary className="flex w-fit cursor-pointer list-none items-center gap-1 text-sm font-semibold text-fg-muted hover:text-fg">
            {t("goals.group.closed")}
            <span className="font-normal text-fg-subtle tabular-nums">{closed.length}</span>
            <ChevronIcon className="h-4 w-4 -rotate-90 group-open:rotate-0" />
          </summary>
          {rows(closed)}
        </details>
      )}
    </div>
  );
}
