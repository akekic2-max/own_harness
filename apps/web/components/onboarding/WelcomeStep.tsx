"use client";

import { Creature } from "@/components/Creature";
import type { Figure } from "@/lib/creature";
import { useT } from "@/lib/i18n";
import { Hero, heroButton } from "./Hero";

// Drei Bots nebeneinander, der mittlere größer. Sie überlappen leicht, damit sie als Team wirken.
const BOTS: { figure: Figure; color: string; className: string }[] = [
  {
    figure: { shape: "cushion", face: "friendly" },
    color: "#16a34a",
    className: "-mr-5 h-24 w-24 sm:h-32 sm:w-32",
  },
  {
    figure: { shape: "mountain", face: "happy" },
    color: "#2563eb",
    className: "z-10 h-36 w-36 sm:h-48 sm:w-48",
  },
  {
    figure: { shape: "ball", face: "beaming" },
    color: "#c026d3",
    className: "-ml-5 h-24 w-24 sm:h-32 sm:w-32",
  },
];

/** Der allererste Bildschirm: Er sagt, wofür die App da ist, bevor sie nach etwas fragt. */
export function WelcomeStep({ onNext }: { onNext: () => void }) {
  const { t } = useT();
  return (
    <Hero
      picture={BOTS.map((bot) => (
        <Creature key={bot.color} {...bot} />
      ))}
      title={t("onboarding.welcome.title")}
      text={t("onboarding.welcome.text")}
    >
      <button type="button" autoFocus onClick={onNext} className={`btn-primary ${heroButton}`}>
        {t("onboarding.welcome.go")}
      </button>
    </Hero>
  );
}
