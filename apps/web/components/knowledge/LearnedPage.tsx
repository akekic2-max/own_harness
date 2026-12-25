"use client";

import { useCallback, useState } from "react";
import { api, type Agent } from "@/lib/api";
import { useMe } from "@/lib/me";
import { BotKnowledgeSection } from "./BotKnowledgeSection";
import { CareSection } from "./CareSection";
import { ChangesSection } from "./ChangesSection";
import { FlagsSection } from "./FlagsSection";
import { useLoaded } from "./useLoaded";

const loadTopics = async () =>
  (await api.fachwissen()).sort((a, b) => b.updated_at.localeCompare(a.updated_at));

/**
 * What the bots learned about the company. The knowledge of each bot comes first, below it what is still open,
 * what changed and how it is kept up to date.
 */
export function LearnedPage({ agents, onFlagsChanged }: { agents: Agent[]; onFlagsChanged: () => void }) {
  const { is_admin: isAdmin } = useMe();
  // Jede Änderung kann Themen, Meldungen und Verlauf betreffen, darum lädt alles gemeinsam neu.
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => {
    setVersion((value) => value + 1);
    onFlagsChanged();
  }, [onFlagsChanged]);
  const topics = useLoaded(loadTopics, version);

  return (
    <div className="space-y-10">
      <BotKnowledgeSection agents={agents} topics={topics} />
      {/* Meldungen und Pflege stammen aus Chats und sind deshalb Sache des Admins. */}
      {isAdmin && (
        <>
          <FlagsSection agents={agents} version={version} onChanged={reload} />
          <ChangesSection topics={topics.data ?? []} version={version} onChanged={reload} />
          <CareSection onFinished={reload} />
        </>
      )}
    </div>
  );
}
