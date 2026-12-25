"use client";

import { useState } from "react";
import { api, type Agent, type DashboardGoal } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { ChevronIcon } from "../Icons";
import { ExpandableText } from "../knowledge/shared";
import { Markdown } from "../Markdown";
import { GoalAgentAvatar } from "./GoalAgentAvatar";
import { GoalForm } from "./GoalForm";
import { GoalQuestion } from "./GoalQuestion";
import { GoalStatusBadge } from "./GoalStatusBadge";
import { ResultFiles } from "./ResultFiles";
import { StatusLine } from "./StatusLine";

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
  const { t } = useT();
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
  return (
    <article className="space-y-6">
      <header>
        <div className="flex items-center gap-2 text-sm text-fg-muted">
          <GoalAgentAvatar agent={agent} name={goal.agent_name} />
          <span className="truncate">{goal.agent_name}</span>
          {goal.status !== "active" && <GoalStatusBadge status={goal.status} />}
        </div>
        <h1 className="mt-2.5 text-2xl leading-tight font-semibold">{goal.title}</h1>
      </header>

      {goal.waiting && !goal.working && (
        <GoalQuestion key={goal.last_update?.id} goal={goal} onAnswered={onChanged} />
      )}

      <dl className="overflow-hidden rounded-2xl border border-stroke bg-card">
        <Fact label={t("goals.detail.outcome")}>
          <ExpandableText
            text={goal.desired_outcome}
            emptyText="–"
            className="whitespace-pre-wrap"
            clampClass="line-clamp-3"
          />
        </Fact>
        {/* Ohne Bericht aus einem Lauf steht hier der Stand, den der Bot im Chat gepflegt hat. */}
        <Fact label={t("goals.detail.done")}>
          <ExpandableText
            text={goal.last_update?.done ?? goal.current_state}
            emptyText="–"
            className="whitespace-pre-wrap"
            clampClass="line-clamp-4"
          />
          <ResultFiles
            key={goal.last_update?.id}
            agentId={goal.agent_id}
            paths={goal.result_files}
          />
        </Fact>
        <Fact label={t("goals.detail.next")}>
          <p className="whitespace-pre-wrap">{goal.next_step || "–"}</p>
        </Fact>
      </dl>

      {/* Zugeklappt, damit das Ziel übersichtlich bleibt. Der Bot pflegt die Notizen selbst. */}
      {(goal.notes || goal.open_notes) && (
        <details className="group">
          <summary className="flex w-fit cursor-pointer list-none items-center gap-1 text-sm font-semibold text-fg-muted hover:text-fg">
            {t("goals.detail.notes")}
            <ChevronIcon className="h-4 w-4 -rotate-90 group-open:rotate-0" />
          </summary>
          <div className="mt-2.5 rounded-2xl border border-stroke bg-card px-5 py-4 text-sm">
            {goal.notes && <Markdown text={goal.notes} />}
            {goal.open_notes && (
              <div className={goal.notes ? "mt-3 border-t border-stroke pt-3" : undefined}>
                <p className="mb-1.5 text-xs text-fg-muted">{t("goals.detail.openNotes")}</p>
                <Markdown text={goal.open_notes} />
              </div>
            )}
          </div>
        </details>
      )}

      {/* Während der Bot arbeitet, schreibt er selbst in das Ziel. Knöpfe kämen ihm dabei in die Quere. */}
      {goal.working ? (
        <StatusLine text={t("goals.working")} />
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {goal.status === "active" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void act(() => api.runGoal(goal.agent_id, goal.slug))}
              className={goal.waiting ? "btn-secondary" : "btn-primary"}
            >
              {t("goals.detail.run")}
            </button>
          )}
          <button type="button" onClick={() => setEditing(true)} className="btn-secondary">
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
              className="btn-secondary"
            >
              {goal.status === "active" ? t("goals.detail.pause") : t("goals.detail.resume")}
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void remove()}
            className="btn-danger sm:ml-auto"
          >
            {t("goals.detail.delete")}
          </button>
        </div>
      )}
      {problem && !goal.working && (
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
      )}
    </article>
  );
}

/** One row of the goal card: a short label on the left, the text on the right. */
function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-x-6 gap-y-1 border-t border-stroke px-5 py-4 first:border-t-0 sm:grid-cols-[9.5rem_minmax(0,1fr)]">
      <dt className="self-start text-sm leading-6 font-semibold">{label}</dt>
      <dd className="min-w-0 text-[0.9375rem] leading-6">{children}</dd>
    </div>
  );
}
