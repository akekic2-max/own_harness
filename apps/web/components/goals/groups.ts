import type { DashboardGoal } from "@/lib/api";

export const isClosed = (goal: DashboardGoal) =>
  goal.status === "completed" || goal.status === "abandoned";

/** Sort goals by what they need from the person. The list and the summary above it both use this. */
export function groupGoals(goals: DashboardGoal[]) {
  const open = goals.filter((goal) => !goal.waiting && !isClosed(goal));
  return {
    waiting: goals.filter((goal) => goal.waiting),
    running: open.filter((goal) => goal.status !== "paused"),
    paused: open.filter((goal) => goal.status === "paused"),
    closed: goals.filter(isClosed),
  };
}
