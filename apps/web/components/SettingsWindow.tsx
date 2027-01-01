"use client";

import { useState } from "react";
import { type Agent, type ModelChoice, type Provider } from "@/lib/api";
import { connection, isOpenedRemotely, switchAgent } from "@/lib/connection";
import { useT, type MessageKey } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { usePreferences, type Preferences } from "@/lib/preferences";
import { Avatar } from "./Avatar";
import { RefreshIcon } from "./Icons";
import { EffortSelect } from "./EffortSelect";
import { ModelSelect } from "./ModelSelect";
import { OverlayWindow } from "./OverlayWindow";
import { ProviderKeyForm } from "./onboarding/KeyForm";
import { NotificationsTab } from "./NotificationsTab";
import { PhoneTab } from "./PhoneTab";
import { PlanSignIn } from "./onboarding/PlanSignIn";
import { ProfileTab } from "./ProfileTab";
import { TeamTab } from "./TeamTab";
import { ThemeChoice } from "./ThemeChoice";
import { UpdateTab } from "./UpdateTab";
import { pillTab, pillTabs } from "./ui";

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
      <h1 className="text-3xl leading-tight font-bold">{t("common.settings.title")}</h1>
      <div className="mt-6 gap-10 md:flex">
        <nav className={`mb-7 md:mb-0 md:w-44 md:shrink-0 md:flex-col ${pillTabs}`}>
          {tabs.map((tab) => (
            <button
              key={tab.key}
              onClick={() => props.onTab(tab.key)}
              aria-current={props.tab === tab.key ? "page" : undefined}
              className={pillTab}
            >
              {tab.label}
            </button>
          ))}
        </nav>
        <section className="min-w-0 flex-1">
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

/** Farbe und Text je Zustand eines Anbieters. */
const STATUS: Record<Provider["status"], { key: MessageKey; className: string }> = {
  ready: {
    key: "common.settings.providers.ready",
    className: "bg-success/12 text-success",
  },
  login: {
    key: "common.settings.providers.login",
    className: "bg-warning/12 text-warning",
  },
  sign_in: {
    key: "common.settings.providers.signIn",
    className: "bg-warning/12 text-warning",
  },
  missing: { key: "common.settings.providers.missing", className: "bg-active text-fg-muted" },
};

/** The key form stays folded until the admin wants to enter or change a key. */
function ProviderKey({ provider, onSaved }: { provider: Provider; onSaved: () => void }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button className="btn-secondary mt-3" onClick={() => setOpen(true)}>
        {t(provider.status === "ready" ? "onboarding.key.replace" : "onboarding.key.add")}
      </button>
    );
  }
  return (
    <div className="mt-3">
      <ProviderKeyForm
        provider={provider}
        onSaved={() => {
          setOpen(false);
          onSaved();
        }}
      />
    </div>
  );
}

/** Zeigt, wo der Agent läuft, und trennt auf Wunsch die Verbindung. */
function ConnectionTab() {
  const { t } = useT();
  const me = useMe();
  return (
    <div className="space-y-4">
      <h3 className="text-xl font-semibold">{t("onboarding.connection.tab")}</h3>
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

/** Oben die Anbieter mit ihren Schlüsseln, darunter das Modell für jeden Bot. */
function ModelsTab({ agents, providers, checking, onRefreshProviders, onSetModel }: Props) {
  const { t } = useT();
  const me = useMe();
  return (
    <div className="space-y-8">
      <div>
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xl font-semibold">{t("common.settings.providers.title")}</h3>
          <button
            onClick={onRefreshProviders}
            disabled={checking}
            className="btn-secondary flex items-center gap-2"
          >
            <RefreshIcon className={`h-4 w-4 ${checking ? "animate-spin" : ""}`} />
            {checking ? t("common.settings.providers.checking") : t("common.settings.providers.refresh")}
          </button>
        </div>
        <p className="mt-1 text-sm text-fg-muted">
          <CodeSpans text={t("common.settings.providers.note")} />
        </p>
        <ul className="mt-4 space-y-2">
          {providers.map((provider) => (
            <li key={provider.key} className="rounded-2xl surface p-4.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="font-semibold">{provider.label}</p>
                  <p className="text-sm text-fg-muted">{provider.description}</p>
                </div>
                <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS[provider.status].className}`}>
                  {t(STATUS[provider.status].key)}
                </span>
              </div>
              {provider.hint && <Hint text={provider.hint} />}
              {me.is_admin && provider.key === "chatgpt" && (
                <div className="mt-3">
                  {/* OpenAI schickt danach zurück an „localhost“, und das gibt es auf dem Handy nicht. */}
                  {isOpenedRemotely() ? (
                    <p className="text-sm text-fg-muted">{t("onboarding.phone.planOnComputer")}</p>
                  ) : (
                    <PlanSignIn provider={provider} onChanged={onRefreshProviders} />
                  )}
                </div>
              )}
              {me.is_admin && provider.needs_key && <ProviderKey provider={provider} onSaved={onRefreshProviders} />}
            </li>
          ))}
          {providers.length === 0 && (
            <li className="text-sm text-fg-muted">
              {checking
                ? t("common.settings.providers.checkingList")
                : t("common.settings.providers.empty")}
            </li>
          )}
        </ul>
      </div>
      <div>
        <h3 className="text-xl font-semibold">{t("common.settings.models.title")}</h3>
        <p className="mt-1 text-sm text-fg-muted">{t("common.settings.models.description")}</p>
        <ul className="mt-4 space-y-2">
          {agents.map((agent) => (
            <li key={agent.id} className="flex flex-wrap items-center gap-3 rounded-2xl surface py-2.5 pr-3 pl-3.5">
              <Avatar agent={agent} />
              <span className="min-w-0 flex-1 font-semibold">{agent.name}</span>
              <ModelSelect
                value={agent.model}
                providers={providers}
                onChange={(choice) => void onSetModel(agent.id, choice)}
                label={t("common.settings.models.forAgent", { name: agent.name })}
              />
              <EffortSelect
                value={agent.model}
                providers={providers}
                onChange={(choice) => void onSetModel(agent.id, choice)}
                variant="field"
                placement="down"
              />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Renders `code` spans written with backticks in a text. */
function CodeSpans({ text }: { text: string }) {
  const parts = text.split("`");
  return (
    <>
      {parts.map((part, i) =>
        i % 2 ? (
          <code key={i} className="rounded-sm bg-active px-1.5 py-0.5 text-xs">
            {part}
          </code>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

/** Renders `code` spans written with backticks in a hint. */
function Hint({ text }: { text: string }) {
  return (
    <p className="mt-3 rounded-lg bg-card px-3 py-2 text-sm text-fg-muted">
      <CodeSpans text={text} />
    </p>
  );
}

/** Sprache, Design, Schriftgröße, Breite, Sendetaste und die Tour. Das gilt nur in diesem Browser. */
function DisplayTab({ onStartTour }: { onStartTour: () => void }) {
  const { t } = useT();
  const { prefs, update } = usePreferences();
  return (
    <div className="space-y-6">
      <ThemeChoice theme={prefs.theme} onChange={(theme) => update({ theme })} />
      <Choice
        label={t("common.settings.language")}
        hint={t("common.settings.language.hint")}
        value={prefs.language}
        options={[
          ["de", t("common.settings.language.de")],
          ["en", t("common.settings.language.en")],
        ]}
        onChange={(language) => update({ language })}
      />
      <Choice
        label={t("common.settings.fontSize")}
        value={prefs.fontSize}
        options={[
          ["small", t("common.settings.fontSize.small")],
          ["normal", t("common.settings.fontSize.normal")],
          ["large", t("common.settings.fontSize.large")],
        ]}
        onChange={(fontSize) => update({ fontSize })}
      />
      <Choice
        label={t("common.settings.width")}
        value={prefs.width}
        options={[
          ["normal", t("common.settings.width.normal")],
          ["wide", t("common.settings.width.wide")],
        ]}
        onChange={(width) => update({ width })}
      />
      <Choice
        label={t("common.settings.sendKey")}
        value={prefs.sendKey}
        options={[
          ["enter", t("common.settings.sendKey.enter")],
          ["ctrl-enter", t("common.settings.sendKey.ctrlEnter")],
        ]}
        onChange={(sendKey) => update({ sendKey })}
      />
      {/* Die Tour zeigt die Bereiche vom Computer, die es auf dem Handy nicht gibt. */}
      <div className="max-md:hidden">
        <button className="btn-secondary" onClick={onStartTour}>
          {t("tour.restart")}
        </button>
        <p className="mt-1.5 text-sm text-fg-muted">{t("tour.restart.hint")}</p>
      </div>
    </div>
  );
}

type ChoiceValue = Preferences["fontSize" | "width" | "sendKey" | "language"];

/** Auswahl mit wenigen festen Möglichkeiten nebeneinander. */
function Choice<V extends ChoiceValue>(props: {
  label: string;
  hint?: string;
  value: V;
  options: [V, string][];
  onChange: (value: V) => void;
}) {
  return (
    <fieldset className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
      <legend className="sr-only">{props.label}</legend>
      <div aria-hidden className="min-w-0 flex-1 basis-60">
        <p className="font-semibold">{props.label}</p>
        {props.hint && <p className="text-sm text-fg-muted">{props.hint}</p>}
      </div>
      <div className="flex gap-1 rounded-full bg-card p-1">
        {props.options.map(([value, text]) => (
          <button
            key={value}
            onClick={() => props.onChange(value)}
            aria-pressed={props.value === value}
            className="rounded-full px-4 py-1.5 text-sm font-medium text-fg-muted hover:text-fg aria-pressed:bg-raised aria-pressed:text-fg aria-pressed:shadow-control"
          >
            {text}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** Chats löschen oder das Gedächtnis eines Bots zurücksetzen. */
function DataTab({ agents, onDeleteAllChats, onResetMemory }: Props) {
  const { t } = useT();
  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-xl font-semibold">{t("common.settings.tab.data")}</h3>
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
