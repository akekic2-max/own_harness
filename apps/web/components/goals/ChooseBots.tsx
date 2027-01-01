"use client";

import { useEffect, useState } from "react";
import { api, type BotCard, type ChosenBot, type DashboardGoal } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Avatar } from "../Avatar";
import { StatusLine } from "./StatusLine";

// Der Vorschlag der KI füllt nur die Auswahl. Gespeichert und gefragt wird erst mit dem Knopf unten.
/** The admin chooses the bots of a goal, says what each one does and starts the goal. */
export function ChooseBots({
  goal,
  onDone,
  onCancel,
}: {
  goal: DashboardGoal;
  onDone: () => Promise<void>;
  onCancel?: () => void;
}) {
  const { t } = useT();
  const [bots, setBots] = useState<BotCard[] | null>(null);
  // Springt gerade ein anderer Bot ein, bleibt trotzdem der gewählte vorausgewählt.
  const [chosen, setChosen] = useState<ChosenBot[]>(() =>
    goal.team.map((bot) => ({ agent_id: bot.id, task: bot.task, leads: bot.should_lead })),
  );
  const [working, setWorking] = useState<"suggest" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .goalCandidates(goal.slug)
      .then(setBots)
      .catch((failure: Error) => setError(failure.message));
  }, [goal.slug]);

  // Vorschlagen und Speichern laufen hierüber: nie beides zugleich, Fehler stehen darunter.
  async function work(kind: "suggest" | "save", action: () => Promise<void>) {
    setWorking(kind);
    setError(null);
    try {
      await action();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setWorking(null);
    }
  }

  const suggest = () => work("suggest", async () => setChosen(await api.suggestGoalBots(goal.slug)));
  const save = () =>
    work("save", async () => {
      await api.chooseGoalBots(goal.slug, chosen);
      await onDone();
    });

  const toggle = (id: string) =>
    setChosen((list) =>
      list.some((item) => item.agent_id === id)
        ? list.filter((item) => item.agent_id !== id)
        : [...list, { agent_id: id, task: "", leads: false }],
    );
  const setTask = (id: string, task: string) =>
    setChosen((list) => list.map((item) => (item.agent_id === id ? { ...item, task } : item)));
  const setLeader = (id: string) =>
    setChosen((list) => list.map((item) => ({ ...item, leads: item.agent_id === id })));
  // Ohne Auswahl koordiniert der erste Bot. Das zeigt die Liste, damit niemand davon überrascht wird.
  const leader = (chosen.find((item) => item.leads) ?? chosen[0])?.agent_id;

  return (
    <section className="surface rounded-3xl px-5 py-6 sm:px-7">
      <h2 className="text-lg font-semibold">{t("goals.choose.title")}</h2>
      <p className="mt-1 text-sm text-fg-muted">
        {t("goals.choose.text")} {t("goals.choose.leadsHint")}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={working !== null || !bots}
          onClick={() => void suggest()}
          className="btn-secondary"
        >
          {t("goals.choose.suggest")}
        </button>
        {working === "suggest" && <StatusLine text={t("goals.choose.suggesting")} />}
      </div>
      {!bots && !error && <StatusLine text={t("goals.choose.loading")} />}
      <ul className="mt-4 space-y-1">
        {bots?.map((bot) => {
          const mine = chosen.find((item) => item.agent_id === bot.id);
          return (
            <li key={bot.id} className="rounded-xl px-2 py-2 hover:bg-hover">
              <label className="flex cursor-pointer items-center gap-3">
                <Avatar agent={bot} size="md" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{bot.name}</span>
                  <span className="block truncate text-sm text-fg-muted">
                    {bot.owner} · {bot.template.tagline}
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={Boolean(mine)}
                  onChange={() => toggle(bot.id)}
                  aria-label={bot.name}
                  className="h-4 w-4"
                />
              </label>
              {mine && (
                <div className="mt-2 flex flex-wrap items-center gap-3 pl-12">
                  <input
                    value={mine.task}
                    onChange={(event) => setTask(bot.id, event.target.value)}
                    maxLength={600}
                    placeholder={t("goals.choose.task", { name: bot.name })}
                    aria-label={t("goals.choose.task", { name: bot.name })}
                    className="min-w-0 flex-1 basis-60 rounded-lg border border-transparent bg-field px-3 py-1.5 text-sm focus-field"
                  />
                  {chosen.length > 1 && (
                    <label className="flex items-center gap-1.5 text-sm text-fg-muted">
                      <input
                        type="radio"
                        name={`leader-${goal.slug}`}
                        checked={leader === bot.id}
                        onChange={() => setLeader(bot.id)}
                      />
                      {t("goals.choose.leads")}
                    </label>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={working !== null || chosen.length === 0}
          onClick={() => void save()}
          className="btn-primary"
        >
          {goal.started ? t("goals.choose.save") : t("goals.choose.start")}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="btn-secondary">
            {t("goals.form.cancel")}
          </button>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
