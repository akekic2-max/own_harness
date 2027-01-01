"use client";

import { useState } from "react";
import { api, type DashboardGoal, type GoalBotState } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { Avatar } from "../Avatar";
import { ExpandableText } from "../knowledge/shared";
import { Markdown } from "../Markdown";
import { formatDay } from "@/lib/dates";
import { twoColumns } from "../ui";
import { ChooseBots } from "./ChooseBots";
import { ConsentCard } from "./ConsentCard";
import { GoalForm } from "./GoalForm";
import { GoalMeasure } from "./GoalMeasure";
import { GoalQuestion } from "./GoalQuestion";
import { GoalStatusBadge } from "./GoalStatusBadge";
import { BotState, GoalTeam } from "./GoalTeam";
import { GoalTimeline } from "./GoalTimeline";
import { actingBot, askedBot, canStart } from "./groups";
import { ResultFiles, type ResultFile } from "./ResultFiles";

// In diesen Lagen gibt es über einen einzelnen Bot nichts zu entscheiden.
const CALM_STATES: GoalBotState[] = ["idle", "planned", "working", "question"];

/** One goal: what is wanted, where it stands, what comes next and everything done so far. */
export function GoalDetail({
  goal,
  onChanged,
  onDeleted,
}: {
  goal: DashboardGoal;
  onChanged: () => Promise<void>;
  onDeleted: () => void;
}) {
  const { t, locale } = useT();
  const { team: isTeam } = useMe();
  const [editing, setEditing] = useState(false);
  const [choosing, setChoosing] = useState(false);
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
      await api.deleteGoal(goal.slug);
      onDeleted();
    });
  }

  if (editing) {
    return (
      <GoalForm
        initial={goal}
        onCancel={() => setEditing(false)}
        onSave={async (values) => {
          await api.updateGoal(goal.slug, values);
          await onChanged();
          setEditing(false);
        }}
      />
    );
  }

  const agree = (agentId: string, agreed: boolean) =>
    void act(() => api.letBotJoin(goal.slug, agentId, agreed));
  const chosen = async () => {
    await onChanged();
    setChoosing(false);
  };

  const agent = actingBot(goal);
  const asked = askedBot(goal);
  const problem = error ?? goal.run_error;
  const asks = goal.waiting && !goal.working;
  const files = resultFiles(goal);
  const mayEdit = !goal.working && goal.may_edit;
  // Arbeitet der eigene Bot allein und ohne Hindernis, sagt die Seite schon alles über ihn.
  const showTeam = isTeam || goal.team.length !== 1 || !CALM_STATES.includes(goal.team[0].state);
  return (
    <article className="flex flex-1 flex-col">
      <header className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:gap-7">
        {agent && <Avatar agent={agent} size={96} />}
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-fg-muted">
            {[
              goal.started
                ? goal.team.map((bot) => bot.name).join(", ")
                : t("goals.row.proposed", { name: goal.proposed_by ?? "" }),
              t("goals.detail.since", { date: formatDay(goal.created, locale) }),
            ].join(", ")}
            {goal.status !== "active" && <GoalStatusBadge status={goal.status} />}
            {!showTeam && goal.team[0].state === "planned" && <BotState bot={goal.team[0]} />}
          </p>
          <h1 className="mt-1 mb-2 text-3xl font-bold text-balance md:text-[2.5rem]">{goal.title}</h1>
          {/* Das Ziel selbst steht direkt unter dem Titel, denn daran misst man alles Weitere. */}
          <ExpandableText
            text={goal.desired_outcome}
            className="max-w-160 text-row leading-[1.4] whitespace-pre-wrap"
            clampClass="line-clamp-3"
          />
        </div>
      </header>

      {/* Zuerst, was die Person entscheiden muss: Bots auswählen oder den eigenen mitmachen lassen. */}
      {(choosing || canStart(goal)) && (
        <div className="mt-7">
          <ChooseBots
            goal={goal}
            onDone={chosen}
            onCancel={choosing ? () => setChoosing(false) : undefined}
          />
        </div>
      )}
      {asked && (
        <div className="mt-7">
          <ConsentCard bot={asked} busy={busy} onAnswer={(agreed) => agree(asked.id, agreed)} />
        </div>
      )}
      {!goal.started && !goal.may_start && (
        <p className="mt-7 text-fg-muted">{t("goals.propose.waiting")}</p>
      )}

      {/* Dann das eine, was jetzt zählt: die Frage oder der Stand mit dem nächsten Schritt. */}
      {asks ? (
        <div className="pt-7 pb-7.5">
          <GoalQuestion key={goal.last_update?.id} goal={goal} onAnswered={onChanged} />
        </div>
      ) : (
        <section className={`${twoColumns} gap-y-6 pt-7 pb-7.5`}>
          <div>
            <h2 className="text-fg-muted">{t("goals.detail.state")}</h2>
            {/* Der Stand kommt aus dem Ziel, denn dort schreibt der Bot auch nach einem Chat hinein. */}
            <ExpandableText
              text={goal.current_state}
              emptyText="–"
              className={`mt-1 whitespace-pre-wrap ${statement(goal.current_state)}`}
              clampClass="line-clamp-5"
            />
          </div>
          <div className="flex flex-col items-start">
            <h2 className="text-fg-muted">
              {goal.working ? t("goals.detail.working") : t("goals.detail.next")}
            </h2>
            <p className={`mt-1 ${statement(goal.next_step)}`}>{goal.next_step || "–"}</p>
            {goal.status === "active" && goal.may_run && !goal.working && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void act(() => api.runGoal(goal.agent_id, goal.slug))}
                className="btn-primary btn-large mt-4"
              >
                {t("goals.detail.run")}
              </button>
            )}
          </div>
        </section>
      )}
      {goal.measure && (
        <div className="pb-7.5">
          <GoalMeasure goal={goal} measure={goal.measure} />
        </div>
      )}

      {goal.started && !choosing && showTeam && (
        <div className="pb-7.5">
          <GoalTeam
            goal={goal}
            onChange={() => setChoosing(true)}
            onAgree={(bot, agreed) => agree(bot.id, agreed)}
          />
        </div>
      )}

      <div className={`${twoColumns} gap-y-8 pb-8`}>
        <section>
          <h2 className="mb-1.5 text-lg font-semibold">{t("goals.detail.history")}</h2>
          <GoalTimeline goal={goal} />
        </section>
        {(goal.notes || goal.open_notes || files.length > 0) && (
          <section>
            <h2 className="mb-1.5 text-lg font-semibold">
              {t(goal.notes || goal.open_notes ? "goals.detail.notes" : "goals.results.title")}
            </h2>
            {goal.notes && (
              <div className="py-2.25">
                <Markdown text={goal.notes} />
              </div>
            )}
            {goal.open_notes && (
              <div className="py-2.25">
                <p className="mb-1 text-sm text-fg-muted">{t("goals.detail.openNotes")}</p>
                <Markdown text={goal.open_notes} />
              </div>
            )}
            {files.length > 0 && (
              <div className="mt-1">
                <ResultFiles files={files} />
              </div>
            )}
          </section>
        )}
      </div>

      {/* Während der Bot arbeitet, schreibt er selbst in das Ziel. Knöpfe kämen ihm dabei in die Quere. */}
      {mayEdit && (
        <div className="mt-auto flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setEditing(true)} className="btn-secondary">
            {t("goals.detail.edit")}
          </button>
          {(goal.status === "active" || goal.status === "paused") && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void act(() =>
                  api.updateGoal(goal.slug, {
                    status: goal.status === "active" ? "paused" : "active",
                  }),
                )
              }
              className="btn-secondary"
            >
              {goal.status === "active" ? t("goals.detail.pause") : t("goals.detail.resume")}
            </button>
          )}
          {goal.started && !choosing && !showTeam && goal.may_start && (
            <button type="button" onClick={() => setChoosing(true)} className="btn-secondary">
              {t("goals.team.change")}
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void remove()}
            className="btn-secondary ml-auto text-danger!"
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

// Kurze Sätze stehen groß da. Ein ausführlicher Bericht wäre in dieser Größe nicht zu lesen.
const SHORT_TEXT = 160;
const statement = (text: string) =>
  text.length <= SHORT_TEXT ? "text-2xl leading-[1.25] font-semibold" : "text-md";

/** Die gemeinsamen Ergebnisse und dazu die Dateien aus dem letzten Bericht, jeder Name nur einmal. */
function resultFiles(goal: DashboardGoal): ResultFile[] {
  const shared = goal.results.map((name) => ({ name, url: api.goalResultUrl(goal.slug, name) }));
  const latest = goal.result_files.map((path) => ({
    name: path.split("/").pop() ?? path,
    url: api.libraryFileUrl(goal.last_update?.agent_id ?? goal.agent_id, path),
  }));
  return [...shared, ...latest.filter((file) => !goal.results.includes(file.name))];
}
