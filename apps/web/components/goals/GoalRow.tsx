"use client";

import type { Agent, DashboardGoal } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { GoalAgentAvatar } from "./GoalAgentAvatar";
import { GoalStatusBadge } from "./GoalStatusBadge";
import { formatGoalRelative, formatGoalTimestamp } from "./format";

/** One compact goal row in the overview list; clicking it opens the detail view. */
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
  const lastUpdate = goal.last_update;
  const needsUser = goal.waiting ? (lastUpdate?.needs_user?.trim() ?? "") : "";
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex min-h-14 w-full items-center gap-3 px-2 py-2.5 text-left transition-colors hover:bg-hover focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent"
      >
        <GoalAgentAvatar agent={agent} name={goal.agent_name} size="md" />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-semibold">{goal.title}</span>
            {showBotName && (
              <span className="max-w-[45%] shrink-0 truncate text-xs text-fg-muted">
                {goal.agent_name}
              </span>
            )}
          </span>
          <span className="mt-0.5 flex items-center gap-1.5 text-sm text-fg-muted">
            {needsUser ? (
              <>
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-600 dark:bg-amber-400"
                  aria-hidden
                />
                <span className="truncate">{t("goals.row.waiting", { text: needsUser })}</span>
              </>
            ) : (
              <span className="truncate">
                {t("goals.row.nextStep", { text: goal.next_step.trim() || "–" })}
              </span>
            )}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-3">
          <GoalStatusBadge status={goal.status} />
          <span
            className="text-xs whitespace-nowrap text-fg-muted tabular-nums"
            title={lastUpdate ? formatGoalTimestamp(lastUpdate.created_at, locale) : undefined}
          >
            {lastUpdate
              ? formatGoalRelative(lastUpdate.created_at, locale)
              : t("goals.noUpdate")}
          </span>
        </span>
      </button>
    </li>
  );
}
