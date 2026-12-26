import type {
  Agent,
  Approval,
  BrandProfile,
  DashboardGoal,
  KnowledgeChange,
} from "@/lib/api";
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
    working: false,
    run_error: null,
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

const color = (hex: string, name: string) => ({ hex, name, role: null, rgb: null, cmyk: null, sources: [] });

export const brand = (t: T): BrandProfile => ({
  brand_name: t("tour.example.brand.name"),
  description: t("tour.example.brand.description"),
  colors: [
    color("#1F4D3A", t("tour.example.brand.color.1")),
    color("#E8B04A", t("tour.example.brand.color.2")),
  ],
  fonts: [],
  tone: { summary: t("tour.example.brand.tone"), traits: [], do: [], dont: [], examples: [] },
  brief: null,
  audience: null,
  positioning: null,
  notes: "",
  updated_at: null,
  generated_by: null,
  edited: [],
});

export const learned = (t: T): KnowledgeChange => ({
  id: 0,
  run_id: null,
  path: "",
  action: "updated",
  reason: "",
  source: "",
  before: t("tour.example.learned.before"),
  after: t("tour.example.learned.after"),
  created_at: NOW(),
  reverted_at: null,
  agents: [],
});
