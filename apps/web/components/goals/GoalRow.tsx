"use client";

import type { DashboardGoal } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { formatDay, formatRelative, formatTimestamp } from "@/lib/dates";
import { AvatarStack } from "../Avatar";
import { RightIcon } from "../Icons";
import { listRow } from "../ui";
import { actingBot, isClosed } from "./groups";

/** One goal in the overview; clicking it opens the goal. */
export function GoalRow({
  goal,
  onOpen,
}: {
  goal: DashboardGoal;
  onOpen: () => void;
}) {
  const { t, locale } = useT();
  const update = goal.last_update;
  // Zuerst der Bot, über den die Person mit dem Ziel zu tun hat, dahinter die anderen.
  const acting = actingBot(goal);
  const bots = acting ? [acting, ...goal.team.filter((bot) => bot.id !== acting.id)] : [];

  // Eine Zeile sagt, was gerade zählt: die laufende Arbeit, das Ergebnis oder der nächste Schritt.
  function summary(): string {
    if (!goal.started) return t("goals.row.proposed", { name: goal.proposed_by ?? "" });
    if (goal.working) return t("goals.row.working");
    if (isClosed(goal)) return update?.done || goal.current_state;
    if (goal.status === "paused")
      return t("goals.row.pausedSince", { date: formatDay(goal.updated, locale) });
    return t("goals.row.next", { text: goal.next_step });
  }

  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className={`w-[calc(100%+1.75rem)] hover:bg-hover ${listRow}`}
      >
        <AvatarStack agents={bots} size={54} max={3} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-row font-semibold">{goal.title}</span>
          <span
            className={`block truncate text-base ${
              goal.working ? "font-semibold text-success" : "text-fg-muted"
            }`}
          >
            {summary()}
          </span>
        </span>
        {update && (
          <span
            className="hidden text-sm whitespace-nowrap text-fg-muted sm:inline"
            title={formatTimestamp(update.created_at, locale)}
          >
            {formatRelative(update.created_at, locale)}
          </span>
        )}
        <RightIcon className="h-4.5 w-4.5 shrink-0" />
      </button>
    </li>
  );
}
