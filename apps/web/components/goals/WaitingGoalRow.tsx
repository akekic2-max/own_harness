"use client";

import type { Agent, DashboardGoal } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Avatar } from "../Avatar";
import { APP_COLOR, tint } from "../ui";
import { questionLine } from "./question";

/** A goal with an open question: built like the other rows, but tinted in the colour of its bot. */
export function WaitingGoalRow({
  goal,
  agent,
  onOpen,
}: {
  goal: DashboardGoal;
  agent?: Agent;
  onOpen: () => void;
}) {
  const { t } = useT();
  return (
    <li
      style={tint(agent?.template.color ?? APP_COLOR)}
      className="tinted tint-card -mx-3 flex flex-wrap items-center gap-4 rounded-2xl px-3 py-4 sm:flex-nowrap"
    >
      {agent && <Avatar agent={agent} size="lg" />}
      <div className="min-w-0 flex-1">
        <p className="truncate text-base font-semibold">{goal.title}</p>
        <p className="mt-0.5 line-clamp-2 text-sm">
          <span className="text-fg-muted">{t("goals.row.asks", { name: goal.agent_name })}</span>{" "}
          {questionLine(goal.last_update?.needs_user ?? "")}
        </p>
      </div>
      <button type="button" onClick={onOpen} className="btn-primary mr-1">
        {t("goals.question.send")}
      </button>
    </li>
  );
}
