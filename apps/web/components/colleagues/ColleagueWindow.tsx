"use client";

import { useEffect, useState } from "react";
import { api, type DashboardGoal, type TeamWorkspace } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Avatar } from "../Avatar";
import { GoalRow } from "../goals/GoalRow";
import { isClosed } from "../goals/groups";
import { LockIcon } from "../Icons";
import { Initial } from "../Initial";
import { OverlayWindow } from "../OverlayWindow";
import { listHeading, listRow } from "../ui";

/** Der Workspace einer anderen Person: ihre Bots und die Ziele, bei denen diese dabei sind. */
export function ColleagueWindow(props: {
  workspace: TeamWorkspace;
  onOpenChat: (agentId: string) => void;
  onOpenGoal: (slug: string) => void;
  onClose: () => void;
}) {
  const { t } = useT();
  const { name, bots } = props.workspace;
  const title = t("common.workspaces.of", { name });
  return (
    <OverlayWindow label={title} onClose={props.onClose} scrollKey={props.workspace.id}>
      <header className="mb-8 flex items-center gap-5">
        <Initial name={name} className="h-18 w-18 text-2xl" />
        <div>
          <h1 className="text-3xl leading-tight font-bold">{title}</h1>
          <p className="mt-1 text-fg-muted">{t("common.workspaces.private", { name })}</p>
        </div>
      </header>
      <h2 className={listHeading}>{t("common.workspaces.botsTitle")}</h2>
      {bots.length === 0 && (
        <p className="mt-2 text-fg-muted">{t("common.workspaces.noBots", { name })}</p>
      )}
      <ul>
        {bots.map((bot) => (
          <li key={bot.id} className={listRow}>
            <Avatar agent={bot} size={54} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-row font-semibold">{bot.name}</span>
              <span className="block truncate text-fg-muted">{bot.template.tagline}</span>
            </span>
            {bot.usable ? (
              <button
                type="button"
                onClick={() => props.onOpenChat(bot.id)}
                aria-label={t("common.workspaces.openChatAria", { name: bot.name })}
                className="btn-secondary"
              >
                {t("common.workspaces.openChat")}
              </button>
            ) : (
              <span className="flex shrink-0 items-center gap-2 text-sm text-fg-muted">
                <LockIcon className="h-4 w-4" />
                {t("common.workspaces.onlyFor", { name })}
              </span>
            )}
          </li>
        ))}
      </ul>
      <GoalsOf workspace={props.workspace} onOpen={props.onOpenGoal} />
    </OverlayWindow>
  );
}

/** Offene und vorgeschlagene Ziele, bei denen mindestens ein Bot der Person dabei ist. */
function GoalsOf({ workspace, onOpen }: { workspace: TeamWorkspace; onOpen: (slug: string) => void }) {
  const { t, language } = useT();
  const [goals, setGoals] = useState<DashboardGoal[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // `language` gehört dazu, weil das Backend einzelne Texte übersetzt liefert.
  useEffect(() => {
    api
      .allGoals()
      .then((list) => {
        setGoals(list);
        setError(null);
      })
      .catch((failure: Error) => setError(failure.message));
  }, [language]);

  const ids = new Set(workspace.bots.map((bot) => bot.id));
  // Wer noch nicht zugestimmt oder abgelehnt hat, arbeitet nicht mit.
  const shown = goals?.filter(
    (goal) =>
      !isClosed(goal) &&
      goal.team.some((bot) => ids.has(bot.id) && bot.state !== "declined" && bot.state !== "asked"),
  );
  return (
    <section>
      <h2 className={listHeading}>{t("common.workspaces.goals", { name: workspace.name })}</h2>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {t("goals.error", { error })}
        </p>
      )}
      {!goals && !error && <p className="mt-2 text-fg-muted">{t("goals.loading")}</p>}
      {shown?.length === 0 && <p className="mt-2 text-fg-muted">{t("common.workspaces.noGoals")}</p>}
      <ul>
        {shown?.map((goal) => <GoalRow key={goal.slug} goal={goal} onOpen={() => onOpen(goal.slug)} />)}
      </ul>
    </section>
  );
}
