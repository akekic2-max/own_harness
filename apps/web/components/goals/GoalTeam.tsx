"use client";

import type { DashboardGoal, GoalBot, GoalBotState } from "@/lib/api";
import { formatDay, formatTimestamp } from "@/lib/dates";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { Avatar } from "../Avatar";

// Gelb heißt: Hier geht es erst weiter, wenn eine Person etwas tut.
const STATE_COLOR: Record<GoalBotState, string> = {
  asked: "text-warning",
  approval: "text-warning",
  question: "text-warning",
  failed: "text-danger",
  working: "text-success",
  declined: "text-fg-subtle",
  off: "text-fg-muted",
  limit: "text-fg-muted",
  planned: "text-fg-muted",
  idle: "text-fg-muted",
};

/** All bots of a goal with their task and what each one is doing right now. */
export function GoalTeam({
  goal,
  onChange,
  onAgree,
}: {
  goal: DashboardGoal;
  /** Opens the choice of bots. */
  onChange: () => void;
  onAgree: (bot: GoalBot, agreed: boolean) => void;
}) {
  const { t } = useT();
  const { team: isTeam } = useMe();
  return (
    <section>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{t("goals.team.title")}</h2>
        {goal.may_start && (
          <button type="button" onClick={onChange} className="btn-secondary">
            {t("goals.team.change")}
          </button>
        )}
      </div>
      <ul className="mt-1.5">
        {goal.team.map((bot) => (
          <li key={bot.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.25">
            <Avatar agent={bot} size={54} />
            <div className="min-w-0 flex-1 basis-56">
              <p className="flex flex-wrap items-center gap-x-2">
                <span className="text-row font-semibold">{bot.name}</span>
                {bot.leads && goal.team.length > 1 && (
                  <span className="rounded-full bg-active px-2 py-0.5 text-xs font-medium text-fg-muted">
                    {t("goals.choose.leads")}
                  </span>
                )}
                {isTeam && (
                  <span className="text-sm text-fg-muted">
                    {t("goals.team.owner", { name: bot.owner })}
                  </span>
                )}
              </p>
              {bot.task && <p className="text-base text-fg-muted">{bot.task}</p>}
            </div>
            <div className="flex flex-col items-end text-sm">
              <BotState bot={bot} />
              {/* Über den eigenen Bot entscheidet man jederzeit neu. Die Anfrage selbst steht oben. Ein
                  Admin, dessen Bot allein arbeitet, pausiert stattdessen das Ziel. */}
              {bot.may_agree && bot.state !== "asked" &&
                (goal.team.length > 1 || !goal.may_start || bot.state === "declined") && (
                <button
                  type="button"
                  onClick={() => onAgree(bot, bot.state === "declined")}
                  className="text-xs text-fg-subtle hover:text-fg"
                >
                  {t(bot.state === "declined" ? "goals.team.join" : "goals.team.leave")}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What the bot is doing, in a few words. */
export function BotState({ bot }: { bot: GoalBot }) {
  const { t, locale } = useT();
  // Auf einen Termin, der schon da ist, wartet der Bot höchstens noch eine halbe Minute.
  const due = bot.next_at !== null && new Date(bot.next_at).getTime() <= Date.now();
  const text =
    bot.state === "planned" && due
      ? t("goals.team.state.soon")
      : t(`goals.team.state.${bot.state}`, {
          name: bot.owner,
          when: bot.next_at ? when(bot.next_at, locale) : "",
        });
  return <span className={STATE_COLOR[bot.state]}>{text}</span>;
}

/** Heute zählt die Uhrzeit, später reicht der Tag. */
const when = (value: string, locale: string) =>
  formatDay(value, locale) === formatDay(new Date().toISOString(), locale)
    ? formatTimestamp(value, locale)
    : formatDay(value, locale);
