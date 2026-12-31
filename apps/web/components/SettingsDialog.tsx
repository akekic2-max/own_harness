"use client";

import { useEffect, useRef, useState } from "react";
import { api, type Agent, type ModelChoice, type Provider } from "@/lib/api";
import { connection, switchAgent } from "@/lib/connection";
import { useT, type MessageKey } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { usePreferences, type Preferences } from "@/lib/preferences";
import { Avatar } from "./Avatar";
import { CloseIcon, RefreshIcon } from "./Icons";
import { EffortSelect } from "./EffortSelect";
import { ModelSelect } from "./ModelSelect";
import { ProviderKeyForm } from "./onboarding/KeyForm";
import { PlanSignIn } from "./onboarding/PlanSignIn";
import { TeamTab } from "./TeamTab";
import { UpdateTab } from "./UpdateTab";
import { dialogBackdrop } from "./ui";

export type SettingsTab = "models" | "display" | "data" | "connection" | "team" | "update";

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
 * Einstellungen mit einem Reiter je Thema. „Team“ sieht nur der Admin, und nur wenn der Agent auf
 * einem Server läuft.
 */
export function SettingsDialog(props: Props) {
  const { t } = useT();
  const me = useMe();
  const ownAgents = props.agents.filter((agent) => agent.owned);
  const dialog = useRef<HTMLDivElement>(null);
  const close = useRef(props.onClose);
  close.current = props.onClose;

  const tabs: { key: SettingsTab; label: string }[] = [
    { key: "models", label: t("common.settings.tab.models") },
    { key: "display", label: t("common.settings.tab.display") },
    { key: "data", label: t("common.settings.tab.data") },
    { key: "connection", label: t("onboarding.connection.tab") },
    ...(me.team && me.is_admin
      ? [{ key: "team" as const, label: t("onboarding.team.tab") }]
      : []),
    { key: "update", label: t("common.settings.tab.update") },
  ];

  useEffect(() => {
    dialog.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className={dialogBackdrop}>
      <button aria-label={t("common.settings.close")} className="absolute inset-0" onClick={props.onClose} />
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label={t("common.settings.title")}
        tabIndex={-1}
        className="relative flex h-[min(640px,100%)] w-full max-w-3xl animate-rise flex-col overflow-hidden rounded-2xl border border-stroke bg-raised shadow-dialog outline-none sm:flex-row"
      >
        <aside className="flex gap-0.5 border-b border-stroke bg-card p-2.5 sm:w-52 sm:flex-col sm:border-r sm:border-b-0">
          <h2 className="hidden px-2.5 pt-1.5 pb-2.5 text-xs font-medium text-fg-subtle sm:block">{t("common.settings.title")}</h2>
          {tabs.map((tab) => (
            <button
              key={tab.key}
              onClick={() => props.onTab(tab.key)}
              aria-current={props.tab === tab.key ? "page" : undefined}
              className="flex h-9 items-center rounded-lg px-2.5 text-left text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg aria-[current=page]:bg-active aria-[current=page]:text-fg"
            >
              {tab.label}
            </button>
          ))}
        </aside>
        <section className="min-h-0 flex-1 overflow-y-auto px-7 py-6">
          <button
            onClick={props.onClose}
            aria-label={t("common.close")}
            className="absolute top-3 right-3 flex h-8 w-8 items-center justify-center rounded-lg text-fg-muted hover:bg-hover hover:text-fg"
          >
            <CloseIcon />
          </button>
          {props.tab === "models" && <ModelsTab {...props} agents={ownAgents} />}
          {props.tab === "display" && <DisplayTab onStartTour={props.onStartTour} />}
          {props.tab === "data" && <DataTab {...props} agents={ownAgents} />}
          {props.tab === "connection" && <ConnectionTab />}
          {props.tab === "team" && <TeamTab />}
          {props.tab === "update" && <UpdateTab />}
        </section>
      </div>
    </div>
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

/** An- und Abmelden beim ChatGPT-Abo. Beim Claude-Abo geht das nur in Claude Code. */
function ChatGptPlan({ provider, onChanged }: { provider: Provider; onChanged: () => void }) {
  const { t } = useT();
  const [problem, setProblem] = useState<string | null>(null);

  async function signOut() {
    try {
      const { confirmed } = await api.signOutOfChatGpt();
      setProblem(confirmed ? null : t("onboarding.plan.onlyHere"));
      onChanged();
    } catch (failure) {
      setProblem((failure as Error).message);
    }
  }

  return (
    <div className="mt-3 space-y-3">
      {provider.status !== "ready" && <PlanSignIn provider={provider} onChanged={onChanged} />}
      {/* Ein Hinweis heißt, dass es eine Anmeldung gibt, die nicht mehr gilt. Abmelden macht Platz für ein
          anderes Konto. */}
      {(provider.status === "ready" || provider.hint) && (
        <button className="btn-secondary" onClick={() => void signOut()}>
          {t("onboarding.plan.signOut")}
        </button>
      )}
      {problem && <p role="alert" className="text-sm text-danger">{problem}</p>}
    </div>
  );
}

/** Zeigt, wo der Agent läuft, und trennt auf Wunsch die Verbindung. */
function ConnectionTab() {
  const { t } = useT();
  const me = useMe();
  return (
    <div className="space-y-4">
      <h3 className="text-lg font-semibold">{t("onboarding.connection.tab")}</h3>
      <p className="text-sm text-fg-muted">
        {me.team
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
        <div className="flex items-center justify-between gap-2 pr-8">
          <h3 className="text-lg font-semibold">{t("common.settings.providers.title")}</h3>
          <button
            onClick={onRefreshProviders}
            disabled={checking}
            className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg disabled:opacity-50"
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
            <li key={provider.key} className="rounded-xl border border-stroke bg-card p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold">{provider.label}</p>
                  <p className="text-sm text-fg-muted">{provider.description}</p>
                </div>
                <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS[provider.status].className}`}>
                  {t(STATUS[provider.status].key)}
                </span>
              </div>
              {provider.hint && <Hint text={provider.hint} />}
              {me.is_admin && provider.key === "chatgpt" && (
                <ChatGptPlan provider={provider} onChanged={onRefreshProviders} />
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
        <h3 className="text-lg font-semibold">{t("common.settings.models.title")}</h3>
        <p className="mt-1 text-sm text-fg-muted">{t("common.settings.models.description")}</p>
        <ul className="mt-4 space-y-2">
          {agents.map((agent) => (
            <li key={agent.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-stroke bg-card py-2.5 pr-2.5 pl-3">
              <Avatar agent={agent} />
              <span className="min-w-0 flex-1 text-sm font-medium">{agent.name}</span>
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
      <h3 className="text-lg font-semibold">{t("common.settings.tab.display")}</h3>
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
        label={t("common.settings.theme")}
        value={prefs.theme}
        options={[
          ["light", t("common.settings.theme.light")],
          ["dark", t("common.settings.theme.dark")],
          ["system", t("common.settings.theme.system")],
        ]}
        onChange={(theme) => update({ theme })}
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
      <div>
        <button className="btn-secondary" onClick={onStartTour}>
          {t("tour.restart")}
        </button>
        <p className="mt-1.5 text-sm text-fg-muted">{t("tour.restart.hint")}</p>
      </div>
    </div>
  );
}

type ChoiceValue = Preferences["theme" | "fontSize" | "width" | "sendKey" | "language"];

/** Auswahl mit wenigen festen Möglichkeiten nebeneinander. */
function Choice<V extends ChoiceValue>(props: {
  label: string;
  hint?: string;
  value: V;
  options: [V, string][];
  onChange: (value: V) => void;
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium">{props.label}</legend>
      <div className="mt-2 inline-flex rounded-xl border border-stroke bg-card p-0.5">
        {props.options.map(([value, text]) => (
          <button
            key={value}
            onClick={() => props.onChange(value)}
            aria-pressed={props.value === value}
            className="rounded-[0.6875rem] px-3.5 py-1.5 text-sm font-medium text-fg-muted hover:text-fg aria-pressed:bg-active aria-pressed:text-fg aria-pressed:shadow-control"
          >
            {text}
          </button>
        ))}
      </div>
      {props.hint && <p className="mt-1.5 text-sm text-fg-muted">{props.hint}</p>}
    </fieldset>
  );
}

/** Chats löschen oder das Gedächtnis eines Bots zurücksetzen. */
function DataTab({ agents, onDeleteAllChats, onResetMemory }: Props) {
  const { t } = useT();
  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold">{t("common.settings.tab.data")}</h3>
        <p className="mt-1 text-sm text-fg-muted">{t("common.settings.data.description")}</p>
      </div>
      {agents.map((agent) => (
        <div key={agent.id} className="rounded-xl border border-stroke bg-card p-4">
          <div className="flex items-center gap-3">
            <Avatar agent={agent} />
            <span className="text-sm font-medium">{agent.name}</span>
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
      className="btn-secondary data-[state=ask]:border-danger/50 data-[state=ask]:text-danger"
      data-state={state}
    >
      {text}
    </button>
  );
}
