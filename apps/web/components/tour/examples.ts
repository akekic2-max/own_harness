import type { Agent, Approval, DashboardGoal } from "@/lib/api";
import type { useT } from "@/lib/i18n";

type T = ReturnType<typeof useT>["t"];

/** Erfundene Inhalte für die Tour. Sie werden nur angezeigt und nie gespeichert. */

const NOW = () => new Date().toISOString();

function goal(agent: Agent, values: Partial<DashboardGoal>): DashboardGoal {
  return {
    agent_id: agent.id,
    agent_name: agent.name,
    slug: "beispiel",
    title: "",
    status: "active",
    created: NOW(),
    updated: NOW(),
    desired_outcome: "",
    current_state: "",
    next_step: "",
    notes: "",
    open_notes: "",
    waiting: false,
    last_update: null,
    result_files: [],
    results: [],
    working: false,
    run_error: null,
    started: true,
    proposed_by: null,
    may_start: false,
    may_edit: false,
    may_run: false,
    measure: null,
    team: [{ ...agent, task: "", leads: true, should_lead: true, state: "idle", next_at: null, may_agree: false }],
    ...values,
  };
}

export const runningGoal = (t: T, agent: Agent) =>
  goal(agent, { title: t("tour.example.goal.title"), next_step: t("tour.example.goal.next") });

export const waitingGoal = (t: T, agent: Agent) =>
  goal(agent, {
    title: t("tour.example.question.title"),
    waiting: true,
    last_update: {
      id: 0,
      agent_id: agent.id,
      agent_name: agent.name,
      created_at: NOW(),
      done: "",
      state: "",
      needs_user: t("tour.example.question.text"),
      answer: null,
      source: "heartbeat",
    },
  });

export const approval = (t: T): Approval => ({
  id: "beispiel",
  tool: "beispiel",
  app: t("tour.example.approval.app"),
  action: t("tour.example.approval.action"),
  args: [
    { name: t("tour.example.approval.to"), value: t("tour.example.approval.toValue") },
    { name: t("tour.example.approval.subject"), value: t("tour.example.approval.subjectValue") },
  ],
  status: "pending",
});
