"use client";

import type { DashboardGoal } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Avatar } from "../Avatar";
import { tint } from "../ui";
import { actingBot, askedBot } from "./groups";
import { questionLine } from "./question";

/**
 * A goal that waits for the person: a question of their bot, a request for their bot or a proposal
 * they can start. Built like the other rows, but tinted in the colour of the bot.
 */
export function WaitingGoalRow({
  goal,
  onOpen,
}: {
  goal: DashboardGoal;
  onOpen: () => void;
}) {
  const { t } = useT();
  const asked = askedBot(goal);
  const agent = goal.waiting ? actingBot(goal) : (asked ?? actingBot(goal));
  const [who, what] = goal.waiting
    ? [t("goals.row.asks", { name: goal.agent_name }), questionLine(goal.last_update?.needs_user ?? "")]
    : asked
      ? [t("goals.row.request"), t("goals.consent.title", { name: asked.name })]
      : [`${t("goals.row.proposed", { name: goal.proposed_by ?? "" })}:`, t("goals.row.start")];
  return (
    <li
      style={agent && tint(agent.template.color)}
      className="tinted tint-card -mx-3 flex flex-wrap items-center gap-4 rounded-2xl px-3 py-4 sm:flex-nowrap"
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
