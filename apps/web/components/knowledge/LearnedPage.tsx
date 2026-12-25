"use client";

import { useCallback, useState } from "react";
import type { Agent } from "@/lib/api";
import { useMe } from "@/lib/me";
import { CareSection } from "./CareSection";
import { ChangesSection } from "./ChangesSection";
import { FlagsSection } from "./FlagsSection";

/** What the bots learned about the company, what they still miss and how it is kept up to date. */
export function LearnedPage({ agents, onFlagsChanged }: { agents: Agent[]; onFlagsChanged: () => void }) {
  const { is_admin: isAdmin } = useMe();
  // Jede Änderung kann Themen, Meldungen und Verlauf betreffen, darum lädt alles gemeinsam neu.
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => {
    setVersion((value) => value + 1);
    onFlagsChanged();
  }, [onFlagsChanged]);

  return (
    <div className="space-y-10">
      <ChangesSection agents={agents} version={version} onChanged={reload} />
      {/* Meldungen und Pflege stammen aus Chats und sind deshalb Sache des Admins. */}
      {isAdmin && (
        <>
          <FlagsSection agents={agents} version={version} onChanged={reload} />
          <CareSection onFinished={reload} />
        </>
      )}
    </div>
  );
}
