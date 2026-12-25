"use client";

import { useState } from "react";
import { api, type Agent, type DashboardGoal } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Avatar } from "../Avatar";
import { ExpandableText } from "../knowledge/shared";
import { Markdown } from "../Markdown";
import { APP_COLOR, tint } from "../ui";
import { formatGoalRelative } from "./format";
import { GoalForm } from "./GoalForm";
import { GoalQuestion } from "./GoalQuestion";
import { GoalStatusBadge } from "./GoalStatusBadge";
import { ResultFiles } from "./ResultFiles";

/** One goal: the open question, what is wanted, what was done last and what comes next. */
export function GoalDetail({
  goal,
  agent,
  onChanged,
  onDeleted,
}: {
  goal: DashboardGoal;
  agent?: Agent;
  onChanged: () => Promise<void>;
  onDeleted: () => void;
}) {
  const { t, locale } = useT();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function act(action: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
      await onChanged();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm(t("goals.detail.deleteConfirm", { title: goal.title }))) return;
    await act(async () => {
      await api.deleteGoal(goal.agent_id, goal.slug);
      onDeleted();
    });
  }

  if (editing) {
    return (
      <GoalForm
        initial={goal}
        onCancel={() => setEditing(false)}
        onSave={async (values) => {
          await api.updateGoal(goal.agent_id, goal.slug, values);
          await onChanged();
          setEditing(false);
        }}
      />
    );
  }

  const problem = error ?? goal.run_error;
  const asks = goal.waiting && !goal.working;
  const quiet = "rounded-lg px-3 py-1.5 text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg";
  return (
    // ENTWURF: Das geöffnete Ziel trägt die Farbe seines Bots.
    <article
      style={{ ...tint(agent?.template.color ?? APP_COLOR), backgroundColor: "transparent" }}
      className="tinted"
    >
      <header className="flex items-center gap-6">
        {agent && <Avatar agent={agent} size="xl" />}
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-sm text-fg-muted">
            {goal.agent_name}
            {goal.status !== "active" && <GoalStatusBadge status={goal.status} />}
          </p>
          <h1 className="mt-1 text-3xl leading-tight font-semibold text-balance">{goal.title}</h1>
        </div>
      </header>

      {/* Oben steht immer das eine, was jetzt zählt: die Frage, die laufende Arbeit oder der nächste Schritt. */}
      <div className="mt-8">
        {asks ? (
          <GoalQuestion key={goal.last_update?.id} goal={goal} onAnswered={onChanged} />
        ) : (
          <section
            style={{ backgroundColor: "color-mix(in oklab, var(--tint) 9%, var(--pane))" }}
            className="flex flex-wrap items-center gap-x-8 gap-y-4 rounded-3xl px-7 py-6"
          >
            <div className="min-w-0 flex-1">
              <h2 className="text-sm text-fg-muted">
                {goal.working ? "Gerade in Arbeit" : t("goals.detail.next")}
              </h2>
              <p className="mt-1 text-lg leading-snug font-semibold">{goal.next_step || "–"}</p>
            </div>
            {goal.status === "active" && !goal.working && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void act(() => api.runGoal(goal.agent_id, goal.slug))}
                className="btn-primary"
              >
                {t("goals.detail.run")}
              </button>
            )}
          </section>
        )}
      </div>

      <dl className="mt-4 divide-y divide-stroke">
        {/* Ohne Bericht aus einem Lauf steht hier der Stand, den der Bot im Chat gepflegt hat. */}
        <Fact
          label={t("goals.detail.done")}
          note={goal.last_update ? formatGoalRelative(goal.last_update.created_at, locale) : undefined}
        >
          <ExpandableText
            text={goal.last_update?.done || goal.current_state}
            emptyText="–"
            className="whitespace-pre-wrap"
            clampClass="line-clamp-4"
          />
          <ResultFiles key={goal.last_update?.id} agentId={goal.agent_id} paths={goal.result_files} />
        </Fact>
        <Fact label={t("goals.detail.outcome")}>
          <ExpandableText
            text={goal.desired_outcome}
            emptyText="–"
            className="whitespace-pre-wrap"
            clampClass="line-clamp-3"
          />
        </Fact>
        {(goal.notes || goal.open_notes) && (
          <Fact label={t("goals.detail.notes")}>
            {goal.notes && <Markdown text={goal.notes} />}
            {goal.open_notes && (
              <div className={goal.notes ? "mt-4" : undefined}>
                <p className="mb-1 text-sm text-fg-muted">{t("goals.detail.openNotes")}</p>
                <Markdown text={goal.open_notes} />
              </div>
            )}
          </Fact>
        )}
      </dl>

      {/* Während der Bot arbeitet, schreibt er selbst in das Ziel. Knöpfe kämen ihm dabei in die Quere. */}
      {!goal.working && (
        <div className="-ml-3 flex flex-wrap items-center border-t border-stroke pt-4">
          <button type="button" onClick={() => setEditing(true)} className={quiet}>
            {t("goals.detail.edit")}
          </button>
          {(goal.status === "active" || goal.status === "paused") && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void act(() =>
                  api.updateGoal(goal.agent_id, goal.slug, {
                    status: goal.status === "active" ? "paused" : "active",
                  }),
                )
              }
              className={quiet}
            >
              {goal.status === "active" ? t("goals.detail.pause") : t("goals.detail.resume")}
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void remove()}
            className={`${quiet} ml-auto hover:text-danger!`}
          >
            {t("goals.detail.delete")}
          </button>
        </div>
      )}
      {problem && !goal.working && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {problem}
        </p>
      )}
    </article>
  );
}

/** Eine Zeile: links die Beschriftung, rechts der Text. */
function Fact({ label, note, children }: { label: string; note?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-x-8 gap-y-1 py-6 sm:grid-cols-[11rem_minmax(0,1fr)]">
      <dt className="text-sm leading-6 text-fg-muted">
        {label}
        {note && <span className="block text-xs text-fg-subtle">{note}</span>}
      </dt>
      <dd className="min-w-0 text-[0.9375rem] leading-6">{children}</dd>
    </div>
  );
}
