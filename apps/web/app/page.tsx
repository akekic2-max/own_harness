"use client";

import { useEffect, useState } from "react";
import { Onboarding } from "@/components/onboarding/Onboarding";
import { PcAway, PcLocked } from "@/components/pcs/PcAway";
import { PcCorner } from "@/components/pcs/PcCorner";
import { Workspace } from "@/components/Workspace";
import { MeContext, type Person } from "@/lib/me";
import { followOtherWindows } from "@/lib/otherWindows";
import { usesOtherPc } from "@/lib/pcs";
import { usePcState } from "@/lib/usePcState";

/**
 * Die einzige Seite der App: erst die Einrichtung, danach der Hauptbildschirm. Ist alles
 * eingerichtet, leitet Onboarding sofort weiter.
 */
export default function Page() {
  const [me, setMe] = useState<Person | null>(null);
  // Der Wunsch nach der Tour fällt in der Einrichtung, starten kann sie erst der Hauptbildschirm.
  const [withTour, setWithTour] = useState(false);
  // Beobachtet wird nur ein anderer PC, und erst wenn die Einrichtung vorbei ist. Sie prüft selbst.
  const [pc, lookAgain] = usePcState(me !== null && usesOtherPc());
  useEffect(() => followOtherWindows(), []);
  if (!me) {
    return (
      <>
        <Onboarding
          onReady={(person, tour = false) => {
            setWithTour(tour);
            setMe(person);
          }}
        />
        <PcCorner />
      </>
    );
  }
  return (
    <MeContext.Provider value={{ ...me, rename: (name) => setMe({ ...me, name }) }}>
      <Workspace startWithTour={withTour} />
      {/* Die Arbeit bleibt darunter stehen und ist wieder da, sobald der PC antwortet. */}
      {pc === "away" && <PcAway onRetry={lookAgain} />}
      {pc === "locked" && <PcLocked />}
      {pc !== "here" && <PcCorner />}
    </MeContext.Provider>
  );
}
