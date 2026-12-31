import type { DashboardGoal } from "@/lib/api";

export const isClosed = (goal: DashboardGoal) =>
  goal.status === "completed" || goal.status === "abandoned";

/** The bot through which the person deals with the goal. */
export const actingBot = (goal: DashboardGoal) =>
  goal.team.find((bot) => bot.id === goal.agent_id) ?? goal.team[0];

/** The person's own bot that is asked to take part, if there is one. */
export const askedBot = (goal: DashboardGoal) =>
  // Vor dem Start steht noch nicht fest, welche Bots gebraucht werden.
  goal.started ? goal.team.find((bot) => bot.state === "asked" && bot.may_agree) : undefined;

/** Whether the person can start this proposed goal. */
export const canStart = (goal: DashboardGoal) => !goal.started && goal.may_start;

/** Whether the goal stands still until this person does something. */
export const needsPerson = (goal: DashboardGoal) =>
  !isClosed(goal) && (goal.waiting || canStart(goal) || Boolean(askedBot(goal)));

/** Sort goals by what they need from the person. The list and the summary above it both use this. */
export function groupGoals(goals: DashboardGoal[]) {
  const open = goals.filter((goal) => !needsPerson(goal) && !isClosed(goal));
  const started = open.filter((goal) => goal.started);
  return {
    waiting: goals.filter(needsPerson),
    running: started.filter((goal) => goal.status !== "paused"),
    paused: started.filter((goal) => goal.status === "paused"),
    proposed: open.filter((goal) => !goal.started),
    closed: goals.filter(isClosed),
  };
}
