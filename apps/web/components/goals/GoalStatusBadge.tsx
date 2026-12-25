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
  active: "bg-success/12 text-success",
  paused: "bg-warning/12 text-warning",
  completed: "bg-accent/10 text-accent",
  abandoned: "bg-active text-fg-muted",
};

export const GOAL_STATUS_ORDER: GoalStatus[] = ["active", "paused", "completed", "abandoned"];

/** Kleines Schild mit dem Status eines Ziels. Einen unbekannten zeigt es unverändert. */
export function GoalStatusBadge({ status }: { status: GoalStatus }) {
  const { t } = useT();
  const labelKey = GOAL_STATUS_LABELS[status];
  const style = GOAL_STATUS_STYLES[status] ?? "bg-active text-fg-muted";
  return (
    <span className={`inline-block shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium first-letter:uppercase ${style}`}>
      {labelKey ? t(labelKey) : status}
    </span>
  );
}
