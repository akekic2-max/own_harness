"use client";

import type { Agent, DashboardGoal } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { ExpandableText } from "../knowledge/shared";
import { GoalAgentAvatar } from "./GoalAgentAvatar";
import { GoalStatusBadge } from "./GoalStatusBadge";
import { formatGoalTimestamp } from "./format";

/** One goal in the dashboard list; clicking it opens the detail view. */
export function GoalCard({
  goal,
  agent,
  onOpen,
}: {
  goal: DashboardGoal;
  agent?: Agent;
  onOpen: () => void;
}) {
  const { t, locale } = useT();
  const lastUpdate = goal.last_update;
  return (
    <li
      onClick={(event) => {
        if ((event.target as HTMLElement).closest("button, a, summary")) return;
        onOpen();
      }}
      className="cursor-pointer rounded-2xl border border-stroke bg-card p-4 transition-colors hover:bg-hover"
    >
      <div className="flex items-start justify-between gap-3">
        <button
          type="button"
          onClick={onOpen}
          className="group min-w-0 flex-1 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <span className="flex items-center gap-1.5 text-xs text-fg-muted">
            <GoalAgentAvatar agent={agent} name={goal.agent_name} />
            <span className="truncate">{goal.agent_name}</span>
          </span>
          <span className="mt-1.5 block text-sm font-medium group-hover:underline">
            {goal.title}
          </span>
        </button>
        <GoalStatusBadge status={goal.status} />
      </div>

      {goal.waiting && lastUpdate?.needs_user && (
        <p className="mt-2 text-sm font-medium text-accent">
          {t("goals.waiting", { text: lastUpdate.needs_user })}
        </p>
      )}

      <dl className="mt-3 space-y-2 text-sm">
        <div>
          <dt className="text-xs text-fg-muted">{t("goals.field.desiredOutcome")}</dt>
          <dd className="mt-0.5 text-fg">
            <ExpandableText
              text={goal.desired_outcome}
              emptyText="–"
              clampClass="line-clamp-2"
            />
          </dd>
        </div>
        <div>
          <dt className="text-xs text-fg-muted">{t("goals.field.currentState")}</dt>
          <dd className="mt-0.5 whitespace-pre-wrap text-fg">{goal.current_state || "–"}</dd>
        </div>
        <div>
          <dt className="text-xs text-fg-muted">{t("goals.field.nextStep")}</dt>
          <dd className="mt-0.5 whitespace-pre-wrap text-fg">{goal.next_step || "–"}</dd>
        </div>
      </dl>

      <p className="mt-3 text-xs text-fg-muted">
        {lastUpdate
          ? t("goals.lastUpdate", { date: formatGoalTimestamp(lastUpdate.created_at, locale) })
          : t("goals.noUpdate")}
      </p>
    </li>
  );
}
