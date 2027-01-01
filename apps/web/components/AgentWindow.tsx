"use client";

import { useEffect, useState } from "react";
import type { Agent, Provider } from "@/lib/api";
import { useT, type MessageKey } from "@/lib/i18n";
import { Avatar } from "./Avatar";
import { LockIcon } from "./Icons";
import { OverlayWindow } from "./OverlayWindow";
import { GeneralTab, type GeneralActions } from "./agent/GeneralTab";
import { InstructionsTab } from "./agent/InstructionsTab";
import { MemoryTab } from "./agent/MemoryTab";
import { RoutinesTab } from "./agent/RoutinesTab";
import { SkillsTab } from "./agent/SkillsTab";
import { GoalsView } from "./goals/GoalsView";
import { pillTab } from "./ui";

type Props = GeneralActions & { agent: Agent; providers: Provider[] };

type Tab = "general" | "instructions" | "memory" | "goals" | "routines" | "skills";

/** Reihenfolge der Reiter. Wem der Bot nicht gehört, der sieht nur die Ziele. */
const TABS: { key: Tab; labelKey: MessageKey }[] = [
  { key: "general", labelKey: "agent.tabs.general" },
  { key: "instructions", labelKey: "agent.tabs.instructions" },
  { key: "memory", labelKey: "agent.tabs.memory" },
  { key: "goals", labelKey: "agent.tabs.goals" },
  { key: "routines", labelKey: "agent.tabs.routines" },
  { key: "skills", labelKey: "agent.tabs.skills" },
];

/**
 * Fenster mit allem zu einem Bot. Jeder Reiter ist ein eigenes Modul: die Ziele unter
 * components/goals/, alle anderen unter components/agent/. Keiner greift auf einen anderen zu.
 */
export function AgentWindow(props: Props) {
  const { agent, onClose } = props;
  const { t, language } = useT();
  // An einem freigeschalteten Bot arbeitet man mit, ändern darf ihn nur der Besitzer.
  const tabs = agent.owned ? TABS : TABS.filter((entry) => entry.key === "goals");
  const [tab, setTab] = useState<Tab>(tabs[0].key);

  // Der Name steht hier, damit die Überschrift schon beim Tippen mitzieht.
  const [nameInput, setNameInput] = useState(agent.name);

  useEffect(() => {
    setNameInput(agent.name);
  }, [agent.id, agent.name]);

  return (
    <OverlayWindow
      label={t("agent.window.editLabel")}
      onClose={onClose}
    >
      {/* Der Bot steht oben über allem. So sieht man jede Änderung an Name und Bild sofort. */}
      <header className="flex items-center gap-5">
        <Avatar agent={agent} size="xl" />
        <div className="min-w-0">
          <h1 className="text-3xl leading-tight font-bold">{nameInput || agent.name}</h1>
          <p className="mt-1 text-base text-balance text-fg-muted">{agent.template.tagline}</p>
          {agent.owned && (
            <p className="mt-1.5 flex items-center gap-1.5 text-xs text-fg-muted">
              <LockIcon className="h-3.5 w-3.5" />
              {t("agent.window.private")}
            </p>
          )}
        </div>
      </header>

      <div className="mt-6 flex flex-wrap items-center gap-1">
        {tabs.map((entry) => (
          <button
            key={entry.key}
            type="button"
            onClick={() => setTab(entry.key)}
            aria-current={tab === entry.key ? "page" : undefined}
            className={pillTab}
          >
            {t(entry.labelKey)}
          </button>
        ))}
      </div>

      {/* Bei einem anderen Bot beginnt jeder Reiter neu, ohne alte Hinweise und Eingaben. */}
      <div key={agent.id} className="mt-8 max-w-[52rem] space-y-8">
        {tab === "general" && (
          <GeneralTab {...props} name={nameInput} onNameChange={setNameInput} />
        )}
        {tab === "instructions" && <InstructionsTab agent={agent} />}
        {tab === "memory" && <MemoryTab agent={agent} />}
        {tab === "goals" && <GoalsView agents={[agent]} only={agent.id} />}
        {/* Bei einer anderen Sprache schließen sich offene Formulare, damit keine alte Meldung stehen bleibt. */}
        {tab === "routines" && <RoutinesTab key={language} agentId={agent.id} />}
        {tab === "skills" && <SkillsTab agent={agent} />}
      </div>
    </OverlayWindow>
  );
}
