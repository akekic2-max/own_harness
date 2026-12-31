"use client";

import type { GoalBot } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Avatar } from "../Avatar";
import { tint } from "../ui";

// Wer zustimmt, soll vorher wissen, was andere danach sehen. Darum steht das hier und nicht nur in
// einer Anleitung.
/** Asks the owner whether their bot takes part, and says what the others get to see. */
export function ConsentCard({
  bot,
  busy,
  onAnswer,
}: {
  bot: GoalBot;
  busy: boolean;
  onAnswer: (agreed: boolean) => void;
}) {
  const { t } = useT();
  return (
    <section
      style={tint(bot.template.color)}
      className="tinted tint-card flex flex-col gap-4 rounded-3xl px-5 py-6 sm:flex-row sm:gap-6 sm:px-7"
    >
      <Avatar agent={bot} size="xl" />
      <div>
        <h2 className="text-lg leading-snug font-semibold">
          {t("goals.consent.title", { name: bot.name })}
        </h2>
        {bot.task && <p className="mt-1">{t("goals.consent.task", { text: bot.task })}</p>}
        <p className="mt-2 max-w-[38rem] text-sm text-fg-muted">{t("goals.consent.text")}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => onAnswer(true)} className="btn-primary">
            {t("goals.consent.yes")}
          </button>
          <button type="button" disabled={busy} onClick={() => onAnswer(false)} className="btn-secondary">
            {t("goals.consent.no")}
          </button>
        </div>
      </div>
    </section>
  );
}
