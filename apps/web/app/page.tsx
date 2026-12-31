"use client";

import { useState } from "react";
import { Onboarding } from "@/components/onboarding/Onboarding";
import { Workspace } from "@/components/Workspace";
import { MeContext, type Person } from "@/lib/me";

/**
 * Die einzige Seite der App: erst die Einrichtung, danach der Hauptbildschirm. Ist alles
 * eingerichtet, leitet Onboarding sofort weiter.
 */
export default function Page() {
  const [me, setMe] = useState<Person | null>(null);
  // Der Wunsch nach der Tour fällt in der Einrichtung, starten kann sie erst der Hauptbildschirm.
  const [withTour, setWithTour] = useState(false);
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
    </MeContext.Provider>
  );
}
