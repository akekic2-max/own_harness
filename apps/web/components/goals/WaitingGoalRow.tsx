"use client";

import type { DashboardGoal } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Avatar } from "../Avatar";
import { actingBot, askedBot } from "./groups";
import { questionLine } from "./question";

/**
 * Ein Ziel, das auf die Person wartet: eine Frage ihres Bots, eine Anfrage für ihren Bot oder ein
 * Vorschlag, den sie starten kann. Die graue Karte hebt es von den anderen Zeilen ab.
 */
export function WaitingGoalRow({
  goal,
  onOpen,
}: {
  goal: DashboardGoal;
  onOpen: () => void;
}) {
  const { t } = useT();
  const [who, what] = reason(goal, t);
  const agent = (!goal.waiting && askedBot(goal)) || actingBot(goal);
  return (
    <li
      className="surface -mx-3 flex flex-wrap items-center gap-4 rounded-3xl px-4 py-5 sm:flex-nowrap"
    >
      {agent && <Avatar agent={agent} size="lg" />}
      <div className="min-w-0 flex-1">
        <p className="truncate text-base font-semibold">{goal.title}</p>
        <p className="mt-0.5 line-clamp-2 text-sm">
          <span className="text-fg-muted">{who}</span> {what}
        </p>
      </div>
      <button type="button" onClick={onOpen} className="btn-primary mr-1">
        {goal.waiting ? t("goals.question.send") : t("goals.row.open")}
      </button>
    </li>
  );
}

/** Who wants something from the person, and what. */
function reason(goal: DashboardGoal, t: ReturnType<typeof useT>["t"]): [string, string] {
  if (goal.waiting) {
    const question = questionLine(goal.last_update?.needs_user ?? "");
    return [t("goals.row.asks", { name: goal.agent_name }), question];
  }
  const asked = askedBot(goal);
  if (asked) return [t("goals.row.request"), t("goals.consent.title", { name: asked.name })];
  return [`${t("goals.row.proposed", { name: goal.proposed_by ?? "" })}:`, t("goals.row.start")];
}
