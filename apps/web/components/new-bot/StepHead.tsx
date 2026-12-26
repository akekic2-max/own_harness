import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";

/** Kopf jedes Schritts: oben die Figur wie auf der Seite eines Bots, darunter Schritt und Titel. */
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
    <header className="flex flex-col items-center text-center">
      {picture}
      <p className="mt-4 text-sm text-fg-muted">{t("agent.new.stepOf", { step })}</p>
      {children}
    </header>
  );
}
