"use client";

import type { GoalStatus } from "@/lib/api";
import { useT, type MessageKey } from "@/lib/i18n";

export const GOAL_STATUS_LABELS: Record<GoalStatus, MessageKey> = {
  active: "agent.goals.status.active",
  paused: "agent.goals.status.paused",
  completed: "agent.goals.status.completed",
  abandoned: "agent.goals.status.abandoned",
};

const GOAL_STATUS_STYLES: Record<GoalStatus, string> = {
  active: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  paused: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  completed: "bg-accent/10 text-accent",
  abandoned: "bg-active text-fg-muted",
};

export const GOAL_STATUS_ORDER: GoalStatus[] = ["active", "paused", "completed", "abandoned"];

export function GoalStatusBadge({ status }: { status: GoalStatus }) {
  const { t } = useT();
  const labelKey = GOAL_STATUS_LABELS[status];
  const style = GOAL_STATUS_STYLES[status] ?? "bg-active text-fg-muted";
  return (
    <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${style}`}>
      {labelKey ? t(labelKey) : status}
    </span>
  );
}
