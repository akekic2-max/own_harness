"use client";

import type { Agent, DashboardGoal } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { EmptyHint } from "../EmptyHint";
import { GoalRow } from "./GoalRow";
import { groupGoals } from "./groups";
import { WaitingGoalRow } from "./WaitingGoalRow";

type Props = {
  goals: DashboardGoal[];
  agents: Agent[];
  onOpen: (goal: DashboardGoal) => void;
};

/** All goals as a calm list. Open questions come first, because the bot cannot continue without them. */
export function GoalList({ goals, agents, onOpen }: Props) {
  const { t } = useT();
  if (goals.length === 0)
    return <EmptyHint title={t("goals.empty.title")} text={t("goals.empty.text")} />;

  const { waiting, running, paused, closed } = groupGoals(goals);
  const row = (Row: typeof GoalRow) => (goal: DashboardGoal) => (
    <Row
      key={`${goal.agent_id}:${goal.slug}`}
      goal={goal}
      agent={agents.find((agent) => agent.id === goal.agent_id)}
      onOpen={() => onOpen(goal)}
    />
  );

  return (
    <div className="space-y-10">
      {waiting.length > 0 && (
        <Group title={t("goals.group.waiting")}>
          <ul className="mt-3 space-y-2.5">{waiting.map(row(WaitingGoalRow))}</ul>
        </Group>
      )}
      {[
        { title: t("goals.group.running"), goals: running },
        { title: t("goals.group.paused"), goals: paused },
        { title: t("goals.group.closed"), goals: closed },
      ]
        .filter((group) => group.goals.length > 0)
        .map((group) => (
          <Group key={group.title} title={group.title}>
            <ul className="stagger mt-1.5 divide-y divide-stroke">{group.goals.map(row(GoalRow))}</ul>
          </Group>
        ))}
    </div>
  );
}

/** Eine Gruppe der Liste mit Überschrift. */
function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-sm font-semibold text-fg-muted">{title}</h2>
      {children}
    </section>
  );
}
