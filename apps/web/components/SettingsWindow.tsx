"use client";

import { useState } from "react";
import { type Agent, type ModelChoice, type Provider } from "@/lib/api";
import { connection, isOpenedRemotely, switchAgent } from "@/lib/connection";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { Avatar } from "./Avatar";
import { DisplayTab } from "./DisplayTab";
import { ModelsTab } from "./ModelsTab";
import { OverlayWindow } from "./OverlayWindow";
import { NotificationsTab } from "./NotificationsTab";
import { PhoneTab } from "./PhoneTab";
import { ProfileTab } from "./ProfileTab";
import { TeamTab } from "./TeamTab";
import { UpdateTab } from "./UpdateTab";
import { pillTab, pillTabs, settingsHeading } from "./ui";

export type SettingsTab = "models" | "profile" | "display" | "notifications" | "phone" | "data" | "connection" | "team" | "update";

type Props = {
  tab: SettingsTab;
  onTab: (tab: SettingsTab) => void;
  onClose: () => void;
  agents: Agent[];
  providers: Provider[];
  checking: boolean;
  onRefreshProviders: () => void;
  onSetModel: (agentId: string, choice: ModelChoice) => Promise<void>;
  onDeleteAllChats: (agentId: string) => Promise<void>;
  onResetMemory: (agentId: string) => Promise<void>;
  onStartTour: () => void;
};

/**
 * Einstellungen, links die Themen und daneben das gewählte. „Profil“ und „Team“ sieht nur der Admin, „Team“ nur, wenn
 * der Agent auf einem Server läuft.
 */
export function SettingsWindow(props: Props) {
  const { t } = useT();
  const me = useMe();
  const ownAgents = props.agents.filter((agent) => agent.owned);

  const tabs: { key: SettingsTab; label: string }[] = [
    { key: "models", label: t("common.settings.tab.models") },
    ...(me.is_admin
      ? [{ key: "profile" as const, label: t("common.settings.tab.profile") }]
      : []),
    { key: "display", label: t("common.settings.tab.display") },
    { key: "notifications", label: t("common.settings.tab.notifications") },
    { key: "phone", label: t("onboarding.phone.tab") },
    { key: "data", label: t("common.settings.tab.data") },
    { key: "connection", label: t("onboarding.connection.tab") },
    ...(me.team && me.is_admin
      ? [{ key: "team" as const, label: t("onboarding.team.tab") }]
      : []),
    { key: "update", label: t("common.settings.tab.update") },
  ];

  return (
    <OverlayWindow label={t("common.settings.title")} onClose={props.onClose} scrollKey={props.tab} main>
      <div className="md:grid md:grid-cols-[13.125rem_minmax(0,1fr)] md:gap-13">
        <div>
          <h1 className="mb-4 text-3xl font-bold md:ml-4 md:text-[1.875rem] md:leading-11.5">
            {t("common.settings.title")}
          </h1>
          <nav className={`max-md:mb-7 md:flex-col md:gap-0 ${pillTabs}`}>
          {tabs.map((tab) => (
            <button
              key={tab.key}
              onClick={() => props.onTab(tab.key)}
              aria-current={props.tab === tab.key ? "page" : undefined}
              className={`md:h-11 md:px-4 md:text-md md:not-aria-[current=page]:text-fg ${pillTab}`}
            >
              {tab.label}
            </button>
          ))}
          </nav>
        </div>
        <section className="min-w-0 md:pr-15">
          {props.tab === "models" && <ModelsTab {...props} agents={ownAgents} />}
          {props.tab === "profile" && <ProfileTab />}
          {props.tab === "display" && <DisplayTab onStartTour={props.onStartTour} />}
          {props.tab === "notifications" && <NotificationsTab />}
          {props.tab === "phone" && <PhoneTab />}
          {props.tab === "data" && <DataTab {...props} agents={ownAgents} />}
          {props.tab === "connection" && <ConnectionTab />}
          {props.tab === "team" && <TeamTab />}
          {props.tab === "update" && <UpdateTab />}
        </section>
      </div>
    </OverlayWindow>
  );
}

/** Zeigt, wo der Agent läuft, und trennt auf Wunsch die Verbindung. */
function ConnectionTab() {
  const { t } = useT();
  const me = useMe();
  return (
    <div className="space-y-4">
      <h3 className={settingsHeading}>{t("onboarding.connection.tab")}</h3>
      <p className="text-sm text-fg-muted">
        {me.team || isOpenedRemotely()
          ? t("onboarding.connection.remote", { address: connection().url })
          : t("onboarding.connection.local")}{" "}
        {me.team && t("onboarding.connection.person", { name: me.name })}
      </p>
      <button
        className="btn-secondary"
        onClick={switchAgent}
      >
        {t("onboarding.connection.change")}
      </button>
    </div>
  );
}

/** Chats löschen oder das Gedächtnis eines Bots zurücksetzen. */
function DataTab({ agents, onDeleteAllChats, onResetMemory }: Props) {
  const { t } = useT();
  return (
    <div className="space-y-6">
      <div>
        <h3 className={settingsHeading}>{t("common.settings.tab.data")}</h3>
        <p className="mt-1 text-sm text-fg-muted">{t("common.settings.data.description")}</p>
      </div>
      {agents.map((agent) => (
        <div key={agent.id} className="rounded-2xl surface p-4.5">
          <div className="flex items-center gap-3">
            <Avatar agent={agent} />
            <span className="font-semibold">{agent.name}</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <ConfirmButton
              label={t("common.settings.data.deleteAllChats")}
              onConfirm={() => onDeleteAllChats(agent.id)}
            />
            <ConfirmButton
              label={t("common.settings.data.resetMemory")}
              onConfirm={() => onResetMemory(agent.id)}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Two-step button: the first click asks, the second one acts. */
function ConfirmButton({ label, onConfirm }: { label: string; onConfirm: () => Promise<void> }) {
  const { t } = useT();
  const [state, setState] = useState<"idle" | "ask" | "done" | "error">("idle");
  const text = {
    idle: label,
    ask: t("common.settings.confirm"),
    done: t("common.settings.done"),
    error: t("common.settings.failed"),
  }[state];
  return (
    <button
      onClick={() => {
        if (state !== "ask") return setState("ask");
        onConfirm().then(
          () => setState("done"),
          () => setState("error"),
        );
      }}
      onBlur={() => state === "ask" && setState("idle")}
      className="btn-secondary data-[state=ask]:text-danger"
      data-state={state}
    >
      {text}
    </button>
  );
}
