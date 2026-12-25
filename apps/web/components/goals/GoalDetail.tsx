"use client";

import { useState } from "react";
import { api, type Agent, type DashboardGoal } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Avatar } from "../Avatar";
import { ExpandableText } from "../knowledge/shared";
import { Markdown } from "../Markdown";
import { APP_COLOR, tint } from "../ui";
import { formatGoalDate } from "./format";
import { GoalForm } from "./GoalForm";
import { GoalQuestion } from "./GoalQuestion";
import { GoalStatusBadge } from "./GoalStatusBadge";
import { GoalTimeline } from "./GoalTimeline";

/** One goal: what is wanted, where it stands, what comes next and everything done so far. */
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

  // Jede Aktion läuft hierüber: nie zwei gleichzeitig, danach neu laden, Fehler anzeigen.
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
  const hasNotes = Boolean(goal.notes || goal.open_notes);
  const quiet = "rounded-lg px-3 py-1.5 text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg";
  return (
    // Das geöffnete Ziel trägt die Farbe seines Bots.
    <article
      style={{ ...tint(agent?.template.color ?? APP_COLOR), backgroundColor: "transparent" }}
      className="tinted"
    >
      <header className="flex flex-col items-start gap-4 sm:flex-row sm:gap-6">
        {agent && <Avatar agent={agent} size="xl" />}
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-sm text-fg-muted">
            {goal.agent_name} · {t("goals.detail.since", { date: formatGoalDate(goal.created, locale) })}
            {goal.status !== "active" && <GoalStatusBadge status={goal.status} />}
          </p>
          <h1 className="mt-1 text-3xl leading-tight font-semibold text-balance">{goal.title}</h1>
          {/* Das Ziel selbst steht direkt unter dem Titel, denn daran misst man alles Weitere. */}
          <ExpandableText
            text={goal.desired_outcome}
            className="mt-2 max-w-[42rem] text-lg leading-snug text-balance whitespace-pre-wrap text-fg-muted"
            clampClass="line-clamp-3"
          />
        </div>
      </header>

      {/* Zuerst das eine, was jetzt zählt: die Frage oder der Stand mit dem nächsten Schritt. */}
      <div className="mt-8">
        {asks ? (
          <GoalQuestion key={goal.last_update?.id} goal={goal} onAnswered={onChanged} />
        ) : (
          <section
            className="tint-card grid gap-x-10 gap-y-6 rounded-3xl px-5 py-6 sm:grid-cols-2 sm:px-7"
          >
            <div>
              <h2 className="text-sm text-fg-muted">{t("goals.detail.state")}</h2>
              {/* Der Stand kommt aus dem Ziel, denn dort schreibt der Bot auch nach einem Chat hinein. */}
              <ExpandableText
                text={goal.current_state}
                emptyText="–"
                className="mt-1 leading-relaxed whitespace-pre-wrap"
                clampClass="line-clamp-5"
              />
            </div>
            <div className="flex flex-col items-start">
              <h2 className="text-sm text-fg-muted">
                {goal.working ? t("goals.detail.working") : t("goals.detail.next")}
              </h2>
              <p className="mt-1 text-lg leading-snug font-semibold">{goal.next_step || "–"}</p>
              {goal.status === "active" && !goal.working && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void act(() => api.runGoal(goal.agent_id, goal.slug))}
                  className="btn-primary mt-4"
                >
                  {t("goals.detail.run")}
                </button>
              )}
            </div>
          </section>
        )}
      </div>

      <div className={`mt-10 mb-8 grid gap-x-12 gap-y-10 ${hasNotes ? "lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" : ""}`}>
        <section>
          <h2 className="mb-4 text-base font-semibold">{t("goals.detail.history")}</h2>
          <GoalTimeline goal={goal} />
        </section>
        {hasNotes && (
          <section>
            <h2 className="mb-4 text-base font-semibold">{t("goals.detail.notes")}</h2>
            {goal.notes && <Markdown text={goal.notes} />}
            {goal.open_notes && (
              <div className={goal.notes ? "mt-4" : undefined}>
                <p className="mb-1 text-sm text-fg-muted">{t("goals.detail.openNotes")}</p>
                <Markdown text={goal.open_notes} />
              </div>
            )}
          </section>
        )}
      </div>

      {/* Während der Bot arbeitet, schreibt er selbst in das Ziel. Knöpfe kämen ihm dabei in die Quere. */}
      {!goal.working && (
        <div className="flex flex-wrap items-center border-t border-stroke pt-4">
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
