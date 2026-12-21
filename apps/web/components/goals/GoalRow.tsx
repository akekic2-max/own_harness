"use client";

import type { Agent, DashboardGoal } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { ChevronIcon } from "../Icons";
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
        className={`flex w-full items-center gap-3.5 rounded-2xl border bg-card p-4 text-left hover:bg-hover ${
          needsUser ? "border-warning/40 hover:border-warning/70" : "border-stroke hover:border-stroke-strong"
        }`}
      >
        <GoalAgentAvatar agent={agent} name={goal.agent_name} size="md" />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-semibold">{goal.title}</span>
            {showBotName && (
              <span className="max-w-[45%] shrink-0 truncate text-xs text-fg-subtle">
                {goal.agent_name}
              </span>
            )}
          </span>
          <span className="mt-1 flex items-center gap-2 text-sm text-fg-muted">
            {needsUser ? (
              <>
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning"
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
        <span className="flex shrink-0 flex-col items-end gap-1.5">
          <GoalStatusBadge status={goal.status} />
          <span
            className="text-xs whitespace-nowrap text-fg-subtle tabular-nums"
            title={lastUpdate ? formatGoalTimestamp(lastUpdate.created_at, locale) : undefined}
          >
            {lastUpdate
              ? formatGoalRelative(lastUpdate.created_at, locale)
              : t("goals.noUpdate")}
          </span>
        </span>
        <ChevronIcon className="h-4 w-4 shrink-0 -rotate-90 text-fg-subtle" />
      </button>
    </li>
  );
}
