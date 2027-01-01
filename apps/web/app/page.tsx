"use client";

import { useEffect, useState } from "react";
import { Onboarding } from "@/components/onboarding/Onboarding";
import { PcAway } from "@/components/pcs/PcAway";
import { Workspace } from "@/components/Workspace";
import { connection, isOpenedRemotely } from "@/lib/connection";
import { MeContext, type Person } from "@/lib/me";
import { followOtherWindows, isAgentElsewhere } from "@/lib/pcs";
import { usePcAnswers } from "@/lib/usePcAnswers";

/**
 * Die einzige Seite der App: erst die Einrichtung, danach der Hauptbildschirm. Ist alles
 * eingerichtet, leitet Onboarding sofort weiter.
 */
export default function Page() {
  const [me, setMe] = useState<Person | null>(null);
  // Der Wunsch nach der Tour fällt in der Einrichtung, starten kann sie erst der Hauptbildschirm.
  const [withTour, setWithTour] = useState(false);
  // Beobachtet wird nur ein anderer PC, und erst wenn die Einrichtung vorbei ist. Sie prüft selbst.
  const watched = me && isAgentElsewhere() && !isOpenedRemotely() ? connection().url : null;
  const pcAnswers = usePcAnswers(watched);
  useEffect(() => followOtherWindows(), []);
  if (!me) {
    return (
      <Onboarding
        onReady={(person, tour = false) => {
          setWithTour(tour);
          setMe(person);
        }}
      />
    );
  }
  return (
    <MeContext.Provider value={{ ...me, rename: (name) => setMe({ ...me, name }) }}>
      <Workspace startWithTour={withTour} />
      {/* Die Arbeit bleibt darunter stehen und ist wieder da, sobald der PC antwortet. */}
      {!pcAnswers && <PcAway />}
    </MeContext.Provider>
  );
}
