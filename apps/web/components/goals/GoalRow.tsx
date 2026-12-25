"use client";

import type { Agent, DashboardGoal } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { ChevronIcon } from "../Icons";
import { GoalAgentAvatar } from "./GoalAgentAvatar";
import { GoalStatusBadge } from "./GoalStatusBadge";
import { formatGoalRelative, formatGoalTimestamp } from "./format";
import { questionLine } from "./question";

/** One goal in the overview; clicking it opens the goal. */
export function GoalRow({
  goal,
  agent,
  showBotName,
  onOpen,
}: {
  goal: DashboardGoal;
  agent?: Agent;
  showBotName: boolean;
  onOpen: () => void;
}) {
  const { t, locale } = useT();
  const update = goal.last_update;
  const closed = goal.status === "completed" || goal.status === "abandoned";

  // Eine Zeile sagt, was gerade zählt: die Frage, die laufende Arbeit oder der nächste Schritt.
  function summary(): string {
    if (goal.working) return t("goals.working");
    if (goal.waiting) return questionLine(update?.needs_user ?? "");
    if (closed) return t("goals.row.done", { text: update?.done || goal.current_state });
    return t("goals.row.next", { text: goal.next_step });
  }

  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className={`flex w-full items-center gap-3.5 rounded-2xl border bg-card p-4 text-left hover:bg-hover ${
          goal.waiting
            ? "border-warning/40 hover:border-warning/70"
            : "border-stroke hover:border-stroke-strong"
        } ${goal.status === "paused" ? "opacity-55" : ""}`}
      >
        <GoalAgentAvatar agent={agent} name={goal.agent_name} size="md" />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="truncate text-sm font-semibold">{goal.title}</span>
            {showBotName && (
              <span className="hidden max-w-[45%] shrink-0 truncate text-xs text-fg-subtle sm:inline">
                {goal.agent_name}
              </span>
            )}
          </span>
          <span className="mt-1 block truncate text-sm text-fg-muted">{summary()}</span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1.5">
          {(goal.status === "paused" || goal.status === "abandoned") && (
            <GoalStatusBadge status={goal.status} />
          )}
          {update && (
            <span
              className="hidden text-xs whitespace-nowrap text-fg-subtle tabular-nums sm:inline"
              title={formatGoalTimestamp(update.created_at, locale)}
            >
              {formatGoalRelative(update.created_at, locale)}
            </span>
          )}
        </span>
        <ChevronIcon className="h-4 w-4 shrink-0 -rotate-90 text-fg-subtle" />
      </button>
    </li>
  );
}
