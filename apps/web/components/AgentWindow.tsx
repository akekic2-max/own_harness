"use client";

import { useEffect, useState } from "react";
import type { Agent, Provider } from "@/lib/api";
import { agentTask } from "@/lib/conversations";
import { useT, type MessageKey } from "@/lib/i18n";
import { HANDHELD, useMediaQuery } from "@/lib/useMediaQuery";
import { Avatar } from "./Avatar";
import { LockIcon } from "./Icons";
import { OverlayWindow } from "./OverlayWindow";
import { PhoneSections } from "./agent/PhoneSections";
import { GeneralTab, type GeneralActions } from "./agent/GeneralTab";
import { InstructionsTab } from "./agent/InstructionsTab";
import { MemoryTab } from "./agent/MemoryTab";
import { RoutinesTab } from "./agent/RoutinesTab";
import { SkillsTab } from "./agent/SkillsTab";
import { GoalsView } from "./goals/GoalsView";
import { pillTab, pillTabs } from "./ui";

type Props = GeneralActions & { agent: Agent; providers: Provider[]; onOpenLibrary: () => void };

type Tab = "general" | "instructions" | "memory" | "goals" | "routines" | "skills";

// Ziele und Gedächtnis pflegt man am Computer, auf dem Handy bleibt es bei dem, was man unterwegs braucht.
const PHONE_TABS: Tab[] = ["general", "instructions", "routines", "skills"];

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
  const handheld = useMediaQuery(HANDHELD);
  const tabs = (agent.owned ? TABS : TABS.filter((entry) => entry.key === "goals")).filter(
    (entry) => !handheld || PHONE_TABS.includes(entry.key),
  );
  const [chosen, setChosen] = useState<Tab | null>(null);
  const tab = (tabs.find((entry) => entry.key === chosen) ?? tabs[0])?.key;

  // Der Name steht hier, damit die Überschrift schon beim Tippen mitzieht.
  const [nameInput, setNameInput] = useState(agent.name);

  useEffect(() => {
    setNameInput(agent.name);
  }, [agent.id, agent.name]);

  const phoneSections = (
    <PhoneSections agent={agent} onOpenLibrary={props.onOpenLibrary} onOpenTools={props.onOpenTools} />
  );

  return (
    <OverlayWindow
      label={t("agent.window.editLabel")}
      onClose={onClose}
      heading={
        <div className="flex min-w-0 items-center gap-3.5 px-2">
          <Avatar agent={agent} size="list" />
          <div className="min-w-0">
            <h1 className="truncate text-lg leading-tight font-semibold">{nameInput || agent.name}</h1>
            <p className="truncate text-sm text-fg-muted">{agentTask(agent)}</p>
          </div>
        </div>
      }
    >
      {/* Der Bot steht oben über allem. So sieht man jede Änderung an Name und Bild sofort. */}
      <header className="hidden items-center gap-5 md:flex">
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

      <div className={`md:mt-6 ${pillTabs}`}>
        {tabs.map((entry) => (
          <button
            key={entry.key}
            type="button"
            onClick={() => setChosen(entry.key)}
            aria-current={tab === entry.key ? "page" : undefined}
            className={pillTab}
          >
            {t(entry.labelKey)}
          </button>
        ))}
      </div>

      {/* Bei einem anderen Bot beginnt jeder Reiter neu, ohne alte Hinweise und Eingaben. */}
      <div key={agent.id} className="mt-6 max-w-[52rem] space-y-8">
        {tab === "general" && (
          <GeneralTab {...props} name={nameInput} onNameChange={setNameInput}>
            {phoneSections}
          </GeneralTab>
        )}
        {!tab && phoneSections}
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
