"use client";

import type { Agent, DashboardGoal } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Avatar } from "../Avatar";
import { formatGoalRelative } from "../goals/format";
import { questionLine } from "../goals/question";
import { ChevronIcon } from "../Icons";
import { tint } from "../ui";

/** ENTWURF. Zwei Varianten für die Übersicht der Ziele. Danach fliegt eine davon raus. */
type Props = { goals: DashboardGoal[]; agents: Agent[]; onOpen: (goal: DashboardGoal) => void };

const isClosed = (goal: DashboardGoal) => goal.status === "completed" || goal.status === "abandoned";

function split(goals: DashboardGoal[]) {
  const open = goals.filter((goal) => !goal.waiting && !isClosed(goal));
  return {
    waiting: goals.filter((goal) => goal.waiting),
    running: open.filter((goal) => goal.status !== "paused"),
    paused: open.filter((goal) => goal.status === "paused"),
    closed: goals.filter(isClosed),
  };
}

/** Eine Zeile in Worten statt Zahlenkacheln. */
export function goalsSummary(goals: DashboardGoal[]): string {
  const { waiting, running, paused } = split(goals);
  return [
    waiting.length && `${waiting.length} wartet auf dich`.replace(/^([2-9]|\d\d+) wartet/, "$1 warten"),
    running.length && `${running.length} in Arbeit`,
    paused.length && `${paused.length} pausiert`,
  ]
    .filter(Boolean)
    .join(" · ");
}

function useParts(goal: DashboardGoal, agents: Agent[]) {
  const { locale } = useT();
  const agent = agents.find((item) => item.id === goal.agent_id);
  return {
    agent,
    color: agent?.template.color ?? "#64748b",
    when: goal.last_update ? formatGoalRelative(goal.last_update.created_at, locale) : "",
    question: questionLine(goal.last_update?.needs_user ?? ""),
  };
}

/* ---------- Variante A: Die Frage steht groß oben, der Rest ist eine ruhige Liste ---------- */

export function GoalsCalm({ goals, agents, onOpen }: Props) {
  const { waiting, running, paused, closed } = split(goals);
  return (
    <div className="space-y-10">
      {waiting.length > 0 && (
        <section>
          <h2 className="text-sm font-semibold text-fg-muted">Wartet auf deine Antwort</h2>
          <ul className="mt-3 space-y-2.5">
            {waiting.map((goal) => (
              <QuestionCard key={goal.slug} goal={goal} agents={agents} onOpen={onOpen} />
            ))}
          </ul>
        </section>
      )}
      <CalmGroup title="In Arbeit" goals={running} agents={agents} onOpen={onOpen} />
      <CalmGroup title="Pausiert" goals={paused} agents={agents} onOpen={onOpen} />
      <CalmGroup title="Abgeschlossen" goals={closed} agents={agents} onOpen={onOpen} />
    </div>
  );
}

/** Aufgebaut wie die anderen Zeilen, nur farbig hinterlegt: Titel des Ziels, darunter die Frage. */
function QuestionCard({ goal, agents, onOpen }: { goal: DashboardGoal } & Omit<Props, "goals">) {
  const { agent, color, question } = useParts(goal, agents);
  return (
    <li
      style={{ ...tint(color), backgroundColor: "color-mix(in oklab, var(--tint) 9%, var(--pane))" }}
      className="tinted -mx-3 flex items-center gap-4 rounded-2xl px-3 py-4"
    >
      {agent && <Avatar agent={agent} size="lg" />}
      <div className="min-w-0 flex-1">
        <p className="truncate text-base font-semibold">{goal.title}</p>
        <p className="mt-0.5 text-sm">
          <span className="text-fg-muted">{goal.agent_name} fragt:</span> {question}
        </p>
      </div>
      <button type="button" onClick={() => onOpen(goal)} className="btn-primary mr-1">
        Antworten
      </button>
    </li>
  );
}

function CalmGroup({ title, goals, agents, onOpen }: { title: string } & Props) {
  if (goals.length === 0) return null;
  return (
    <section>
      <h2 className="text-sm font-semibold text-fg-muted">{title}</h2>
      <ul className="stagger mt-1.5 divide-y divide-stroke">
        {goals.map((goal) => (
          <CalmRow key={goal.slug} goal={goal} agents={agents} onOpen={onOpen} />
        ))}
      </ul>
    </section>
  );
}

function CalmRow({ goal, agents, onOpen }: { goal: DashboardGoal } & Omit<Props, "goals">) {
  const { agent, when } = useParts(goal, agents);
  const line = goal.working
    ? "Arbeitet gerade daran"
    : isClosed(goal)
      ? goal.last_update?.done
      : `Als Nächstes: ${goal.next_step}`;
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(goal)}
        className="group -mx-3 flex w-[calc(100%+1.5rem)] items-center gap-4 rounded-xl px-3 py-4 text-left hover:bg-hover"
      >
        {agent && <Avatar agent={agent} size="lg" />}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-semibold">{goal.title}</span>
          <span className={`mt-0.5 block truncate text-sm ${goal.working ? "font-medium text-success" : "text-fg-muted"}`}>
            {line}
          </span>
        </span>
        <span className="text-xs whitespace-nowrap text-fg-subtle">{when}</span>
        <ChevronIcon className="h-4 w-4 -rotate-90 text-fg-subtle transition-transform group-hover:translate-x-0.5" />
      </button>
    </li>
  );
}

/* ---------- Variante B: Tafel mit drei Spalten, jede Karte in der Farbe ihres Bots ---------- */

export function GoalsBoard({ goals, agents, onOpen }: Props) {
  const { waiting, running, paused, closed } = split(goals);
  const columns = [
    { title: "Wartet auf dich", goals: waiting },
    { title: "In Arbeit", goals: running },
    { title: "Pausiert und fertig", goals: [...paused, ...closed] },
  ];
  return (
    <div className="grid items-start gap-5 lg:grid-cols-3">
      {columns.map((column) => (
        <section key={column.title}>
          <h2 className="mb-3 flex items-baseline gap-2 text-sm font-semibold">
            {column.title}
            <span className="font-normal text-fg-subtle tabular-nums">{column.goals.length}</span>
          </h2>
          <ul className="stagger space-y-3">
            {column.goals.map((goal) => (
              <BoardCard key={goal.slug} goal={goal} agents={agents} onOpen={onOpen} />
            ))}
          </ul>
          {column.goals.length === 0 && (
            <p className="rounded-2xl border border-dashed border-stroke-strong px-4 py-6 text-center text-sm text-fg-muted">
              Gerade nichts
            </p>
          )}
        </section>
      ))}
    </div>
  );
}

function BoardCard({ goal, agents, onOpen }: { goal: DashboardGoal } & Omit<Props, "goals">) {
  const { agent, color, when, question } = useParts(goal, agents);
  const quiet = goal.status === "paused" || isClosed(goal);
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(goal)}
        style={{
          ...tint(color),
          backgroundColor: `color-mix(in oklab, var(--tint) ${quiet ? 4 : 10}%, var(--pane))`,
        }}
        className="tinted flex w-full flex-col rounded-2xl p-4 text-left transition-transform hover:-translate-y-0.5"
      >
        <span className="flex w-full items-center gap-2.5">
          {agent && <Avatar agent={agent} size="md" />}
          <span className="min-w-0 flex-1 truncate text-xs text-fg-muted">{goal.agent_name}</span>
          <span className="text-xs whitespace-nowrap text-fg-subtle">{when}</span>
        </span>
        <span className="mt-3 text-base leading-snug font-semibold text-balance">{goal.title}</span>
        <span className="mt-1.5 text-sm leading-snug text-fg-muted">
          {goal.waiting
            ? question
            : goal.working
              ? "Arbeitet gerade daran"
              : isClosed(goal)
                ? goal.last_update?.done
                : `Als Nächstes: ${goal.next_step}`}
        </span>
        {goal.waiting && <span className="btn-primary mt-4 w-full text-center">Antworten</span>}
      </button>
    </li>
  );
}
