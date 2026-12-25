"use client";

import type { DashboardGoal } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { groupGoals } from "./groups";

/** One line in words under the title, for example "1 wartet auf dich · 2 in Arbeit". */
export function GoalsSummary({ goals }: { goals: DashboardGoal[] }) {
  const { t } = useT();
  const { waiting, running, paused } = groupGoals(goals);
  const parts = [
    waiting.length === 1 && t("goals.summary.waiting.one"),
    waiting.length > 1 && t("goals.summary.waiting.other", { count: waiting.length }),
    running.length > 0 && t("goals.summary.running", { count: running.length }),
    paused.length > 0 && t("goals.summary.paused", { count: paused.length }),
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return <p className="mt-1 text-sm text-fg-muted">{parts.join(" · ")}</p>;
}
