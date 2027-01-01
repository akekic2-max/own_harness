"use client";

import type { DashboardGoal } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { EmptyHint } from "../EmptyHint";
import { listHeading } from "../ui";
import { GoalRow } from "./GoalRow";
import { groupGoals } from "./groups";
import { WaitingGoalRow } from "./WaitingGoalRow";

type Props = {
  goals: DashboardGoal[];
  onOpen: (goal: DashboardGoal) => void;
  onChanged: () => Promise<void>;
};

/** All goals as a calm list. Open questions come first, because the bot cannot continue without them. */
export function GoalList({ goals, onOpen, onChanged }: Props) {
  const { t } = useT();
  if (goals.length === 0)
    return <EmptyHint title={t("goals.empty.title")} text={t("goals.empty.text")} />;

  const { waiting, running, paused, proposed, closed } = groupGoals(goals);
  return (
    <>
      {waiting.length > 0 && (
        <section>
          <h2 className="sr-only">{t("goals.group.waiting")}</h2>
          <ul className="space-y-3">
            {waiting.map((goal) => (
              <WaitingGoalRow key={goal.slug} goal={goal} onOpen={() => onOpen(goal)} onChanged={onChanged} />
            ))}
          </ul>
        </section>
      )}
      {[
        { title: t("goals.group.running"), goals: running },
        { title: t("goals.group.paused"), goals: paused },
        { title: t("goals.group.proposed"), goals: proposed },
        { title: t("goals.group.closed"), goals: closed },
      ]
        .filter((group) => group.goals.length > 0)
        .map((group) => (
          <section key={group.title}>
            <h2 className={listHeading}>{group.title}</h2>
            <ul>
              {group.goals.map((goal) => (
                <GoalRow key={goal.slug} goal={goal} onOpen={() => onOpen(goal)} />
              ))}
            </ul>
          </section>
        ))}
    </>
  );
}
