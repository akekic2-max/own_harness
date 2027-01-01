"use client";

import { Creature } from "@/components/Creature";
import type { Agent } from "@/lib/api";
import { figureOf } from "@/lib/creature";
import { useT } from "@/lib/i18n";
import { Hero, heroButton } from "./Hero";

/** Zeigt den fertigen Bot. Von hier geht es direkt zur ersten Aufgabe oder erst in die Tour. */
export function ReadyStep(props: { bot: Agent; onStart: () => void; onTour: () => void }) {
  const { t } = useT();
  const { bot } = props;
  return (
    <Hero
      picture={
        <Creature
          figure={figureOf(bot)}
          color={bot.template.color}
          className="h-36 w-36 sm:h-48 sm:w-48"
        />
      }
      title={t("onboarding.ready.title", { name: bot.name })}
      text={t("onboarding.ready.text")}
    >
      <button type="button" autoFocus onClick={props.onStart} className={`btn-primary ${heroButton}`}>
        {t("onboarding.ready.start")}
      </button>
      {/* Die Tour zeigt die Bereiche vom Computer, die es auf dem Handy nicht gibt. */}
      <button type="button" onClick={props.onTour} className={`btn-secondary max-md:hidden ${heroButton}`}>
        {t("onboarding.ready.tour")}
      </button>
    </Hero>
  );
}
