import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";

/** Kopf jedes Schritts: links die Figur wie auf der Seite eines Bots, daneben Schritt und Titel. */
export function StepHead({
  step,
  picture,
  children,
}: {
  step: number;
  picture: ReactNode;
  children: ReactNode;
}) {
  const { t } = useT();
  return (
    <header className="flex flex-wrap items-center gap-x-5 gap-y-4">
      {picture}
      {/* Ist das Bild breit oder der Bildschirm schmal, rückt der Text darunter. */}
      <div className="min-w-0 grow basis-96">
        <p className="text-sm text-fg-muted">{t("agent.new.stepOf", { step })}</p>
        {children}
      </div>
    </header>
  );
}
