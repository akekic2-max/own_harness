"use client";

import type { DashboardGoal } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Avatar } from "../Avatar";
import { questionCard } from "../ui";
import { GoalQuestion } from "./GoalQuestion";
import { actingBot, askedBot } from "./groups";

/**
 * Ein Ziel, das auf die Person wartet: eine Frage ihres Bots, eine Anfrage für ihren Bot oder ein
 * Vorschlag, den sie starten kann. Eine Frage lässt sich gleich hier beantworten.
 */
export function WaitingGoalRow({
  goal,
  onOpen,
  onChanged,
}: {
  goal: DashboardGoal;
  onOpen: () => void;
  onChanged: () => Promise<void>;
}) {
  const { t } = useT();
  const asked = askedBot(goal);
  // Die Reihenfolge zählt: Eine Frage hält den Bot auf, darum steht sie vor Anfrage und Vorschlag.
  if (goal.waiting) {
    return (
      <li>
        {/* Eine neue Frage beginnt mit leerem Feld, sonst ginge die alte Antwort an sie. */}
        <GoalQuestion key={goal.last_update?.id} goal={goal} onAnswered={onChanged} onOpen={onOpen} />
      </li>
    );
  }
  const agent = asked ?? actingBot(goal);
  return (
    <li className={questionCard}>
      {agent && <Avatar agent={agent} size={84} />}
      <div className="min-w-0 flex-1">
        <p>
          {asked
            ? t("goals.consent.title", { name: asked.name })
            : t("goals.row.proposed", { name: goal.proposed_by ?? "" })}
        </p>
        <p className="mt-0.5 mb-3.5 max-w-170 text-question font-semibold text-balance">{goal.title}</p>
        <button type="button" onClick={onOpen} className="btn-primary">
          {t("goals.row.open")}
        </button>
      </div>
    </li>
  );
}
