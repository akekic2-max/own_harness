"use client";

import type { Agent, DashboardGoal } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Avatar } from "../Avatar";
import { ChevronIcon } from "../Icons";
import { formatGoalRelative, formatGoalTimestamp } from "./format";
import { isClosed } from "./groups";

/** One goal in the overview; clicking it opens the goal. */
export function GoalRow({
  goal,
  agent,
  onOpen,
}: {
  goal: DashboardGoal;
  agent?: Agent;
  onOpen: () => void;
}) {
  const { t, locale } = useT();
  const update = goal.last_update;

  // Eine Zeile sagt, was gerade zählt: die laufende Arbeit, das Ergebnis oder der nächste Schritt.
  function summary(): string {
    if (goal.working) return t("goals.row.working");
    if (isClosed(goal)) return update?.done || goal.current_state;
    return t("goals.row.next", { text: goal.next_step });
  }

  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="group -mx-3 flex w-[calc(100%+1.5rem)] items-center gap-4 rounded-xl px-3 py-4 text-left hover:bg-hover"
      >
        {agent && <Avatar agent={agent} size="lg" />}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-semibold">{goal.title}</span>
          <span
            className={`mt-0.5 block truncate text-sm ${
              goal.working ? "font-medium text-success" : "text-fg-muted"
            }`}
          >
            {summary()}
          </span>
        </span>
        {update && (
          <span
            className="hidden text-xs whitespace-nowrap text-fg-subtle sm:inline"
            title={formatGoalTimestamp(update.created_at, locale)}
          >
            {formatGoalRelative(update.created_at, locale)}
          </span>
        )}
        <ChevronIcon className="h-4 w-4 shrink-0 -rotate-90 text-fg-subtle transition-transform group-hover:translate-x-0.5" />
      </button>
    </li>
  );
}
