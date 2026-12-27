"use client";

import { useCallback, useState } from "react";
import { Onboarding } from "@/components/onboarding/Onboarding";
import { Workspace } from "@/components/Workspace";
import { MeContext, type Me } from "@/lib/me";

/**
 * Die einzige Seite der App: erst die Einrichtung, danach der Hauptbildschirm. Ist alles
 * eingerichtet, leitet Onboarding sofort weiter.
 */
export default function Page() {
  const [me, setMe] = useState<Me | null>(null);
  // Der bei der Einrichtung angelegte Bot, damit auch er den Hinweis auf Routine und Ziel zeigt.
  const [newBot, setNewBot] = useState<string | null>(null);
  const start = useCallback((person: Me, botId?: string) => {
    setMe(person);
    setNewBot(botId ?? null);
  }, []);
  if (!me) return <Onboarding onReady={start} />;
  return (
    <MeContext.Provider value={me}>
      <Workspace newBot={newBot} />
    </MeContext.Provider>
  );
}
