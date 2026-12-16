"use client";

import { useEffect, useRef, useState } from "react";
import type { Agent, ModelChoice, Provider } from "@/lib/api";
import { usePreferences, type Preferences } from "@/lib/preferences";
import { Avatar } from "./Avatar";
import { CloseIcon, RefreshIcon } from "./Icons";

export type SettingsTab = "models" | "display" | "data";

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
};

const TABS: { key: SettingsTab; label: string }[] = [
  { key: "models", label: "Modelle" },
  { key: "display", label: "Darstellung" },
  { key: "data", label: "Daten" },
];

export function SettingsDialog(props: Props) {
  const dialog = useRef<HTMLDivElement>(null);
  const close = useRef(props.onClose);
  close.current = props.onClose;

  useEffect(() => {
    dialog.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4">
      <button aria-label="Einstellungen schließen" className="absolute inset-0" onClick={props.onClose} />
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label="Einstellungen"
        tabIndex={-1}
        className="relative flex h-[min(640px,90dvh)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl outline-none sm:flex-row dark:bg-neutral-900"
      >
        <aside className="flex gap-1 border-b border-neutral-200 p-3 sm:w-48 sm:flex-col sm:border-r sm:border-b-0 dark:border-neutral-800">
          <h2 className="hidden px-2 pb-2 text-sm font-semibold sm:block">Einstellungen</h2>
          {TABS.map((tab) => (
            <button
              key={tab.key}
              onClick={() => props.onTab(tab.key)}
              aria-current={props.tab === tab.key ? "page" : undefined}
              className="rounded-lg px-3 py-2 text-left text-sm hover:bg-neutral-100 aria-[current=page]:bg-neutral-100 aria-[current=page]:font-medium dark:hover:bg-neutral-800 dark:aria-[current=page]:bg-neutral-800"
            >
              {tab.label}
            </button>
          ))}
        </aside>
        <section className="min-h-0 flex-1 overflow-y-auto p-6">
          <button
            onClick={props.onClose}
            aria-label="Schließen"
            className="absolute top-3 right-3 rounded-full p-2 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            <CloseIcon />
          </button>
          {props.tab === "models" && <ModelsTab {...props} />}
          {props.tab === "display" && <DisplayTab />}
          {props.tab === "data" && <DataTab {...props} />}
        </section>
      </div>
    </div>
  );
}

const STATUS: Record<Provider["status"], { text: string; className: string }> = {
  ready: { text: "Verbunden", className: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" },
  login: { text: "Anmeldung nötig", className: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  missing: { text: "Nicht installiert", className: "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400" },
};

function ModelsTab({ agents, providers, checking, onRefreshProviders, onSetModel }: Props) {
  return (
    <div className="space-y-8">
      <div>
        <div className="flex items-center justify-between gap-2 pr-8">
          <h3 className="text-lg font-semibold">KI-Anbieter</h3>
          <button
            onClick={onRefreshProviders}
            disabled={checking}
            className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm text-neutral-600 hover:bg-neutral-100 disabled:opacity-50 dark:text-neutral-300 dark:hover:bg-neutral-800"
          >
            <RefreshIcon className={`h-4 w-4 ${checking ? "animate-spin" : ""}`} />
            {checking ? "Prüft …" : "Erneut prüfen"}
          </button>
        </div>
        <p className="mt-1 text-sm text-neutral-500">
          Die Anbieter laufen über ihre eigenen Programme auf diesem Rechner und nutzen deine Abos.
          Die Anmeldung erfolgt einmalig im Terminal.
        </p>
        <ul className="mt-4 space-y-2">
          {providers.map((provider) => (
            <li key={provider.key} className="rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="font-medium">{provider.label}</p>
                  <p className="text-sm text-neutral-500">{provider.description}</p>
                </div>
                <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS[provider.status].className}`}>
                  {STATUS[provider.status].text}
                </span>
              </div>
              {provider.hint && <Hint text={provider.hint} />}
            </li>
          ))}
          {providers.length === 0 && (
            <li className="text-sm text-neutral-500">{checking ? "Prüft die Anbieter …" : "Keine Anbieter gefunden."}</li>
          )}
        </ul>
      </div>
      <div>
        <h3 className="text-lg font-semibold">Modell je Agent</h3>
        <p className="mt-1 text-sm text-neutral-500">
          Jeder Agent kann ein anderes Modell nutzen. Wechselst du mitten im Chat, nimmt der Agent den
          bisherigen Verlauf mit.
        </p>
        <ul className="mt-4 space-y-2">
          {agents.map((agent) => (
            <li key={agent.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
              <Avatar agent={agent} />
              <span className="min-w-0 flex-1 text-sm font-medium">{agent.name}</span>
              <ModelSelect
                value={agent.model}
                providers={providers}
                onChange={(choice) => void onSetModel(agent.id, choice)}
                label={`Modell für ${agent.name}`}
              />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Renders `code` spans written with backticks in a hint. */
function Hint({ text }: { text: string }) {
  const parts = text.split("`");
  return (
    <p className="mt-3 rounded-lg bg-neutral-50 px-3 py-2 text-sm text-neutral-700 dark:bg-neutral-800/60 dark:text-neutral-300">
      {parts.map((part, i) =>
        i % 2 ? (
          <code key={i} className="rounded bg-neutral-200 px-1 py-0.5 text-xs dark:bg-neutral-700">
            {part}
          </code>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </p>
  );
}

export function ModelSelect(props: {
  value: ModelChoice;
  providers: Provider[];
  onChange: (choice: ModelChoice) => void;
  label: string;
  className?: string;
}) {
  const current = `${props.value.provider}|${props.value.model}`;
  const known = props.providers.some(
    (p) => p.key === props.value.provider && (props.value.model === "" || p.models.some((m) => m.id === props.value.model)),
  );
  return (
    <select
      aria-label={props.label}
      value={current}
      onChange={(event) => {
        const [provider, ...rest] = event.target.value.split("|");
        props.onChange({ provider, model: rest.join("|") });
      }}
      className={
        props.className ??
        "max-w-full rounded-lg border border-neutral-200 bg-white px-2 py-1.5 text-sm dark:border-neutral-700 dark:bg-neutral-900"
      }
    >
      {!known && <option value={current}>{props.value.provider} · {props.value.model || "Standard"}</option>}
      {props.providers.map((provider) => (
        <optgroup key={provider.key} label={`${provider.label}${provider.status === "ready" ? "" : " (nicht verbunden)"}`}>
          <option value={`${provider.key}|`} disabled={provider.status !== "ready"}>
            {provider.label} · Standard
          </option>
          {provider.models.map((model) => (
            <option key={model.id} value={`${provider.key}|${model.id}`} disabled={provider.status !== "ready"}>
              {provider.label} · {model.label}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

function DisplayTab() {
  const { prefs, update } = usePreferences();
  return (
    <div className="space-y-6">
      <h3 className="text-lg font-semibold">Darstellung</h3>
      <Choice
        label="Design"
        value={prefs.theme}
        options={[
          ["light", "Hell"],
          ["dark", "Dunkel"],
          ["system", "Wie System"],
        ]}
        onChange={(theme) => update({ theme })}
      />
      <Choice
        label="Schriftgröße"
        value={prefs.fontSize}
        options={[
          ["small", "Klein"],
          ["normal", "Normal"],
          ["large", "Groß"],
        ]}
        onChange={(fontSize) => update({ fontSize })}
      />
      <Choice
        label="Breite des Chats"
        value={prefs.width}
        options={[
          ["normal", "Normal"],
          ["wide", "Breit"],
        ]}
        onChange={(width) => update({ width })}
      />
      <Choice
        label="Senden mit"
        value={prefs.sendKey}
        options={[
          ["enter", "Enter"],
          ["ctrl-enter", "Strg + Enter"],
        ]}
        onChange={(sendKey) => update({ sendKey })}
      />
    </div>
  );
}

function Choice<V extends Preferences[keyof Preferences]>(props: {
  label: string;
  value: V;
  options: [V, string][];
  onChange: (value: V) => void;
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium">{props.label}</legend>
      <div className="mt-2 inline-flex rounded-xl bg-neutral-100 p-1 dark:bg-neutral-800">
        {props.options.map(([value, text]) => (
          <button
            key={value}
            onClick={() => props.onChange(value)}
            aria-pressed={props.value === value}
            className="rounded-lg px-3 py-1.5 text-sm text-neutral-600 aria-pressed:bg-white aria-pressed:font-medium aria-pressed:text-neutral-900 aria-pressed:shadow-sm dark:text-neutral-300 dark:aria-pressed:bg-neutral-950 dark:aria-pressed:text-white"
          >
            {text}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function DataTab({ agents, onDeleteAllChats, onResetMemory }: Props) {
  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold">Daten</h3>
        <p className="mt-1 text-sm text-neutral-500">
          Alles liegt nur auf diesem Rechner. Gelöschtes lässt sich nicht wiederherstellen.
        </p>
      </div>
      {agents.map((agent) => (
        <div key={agent.id} className="rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
          <div className="flex items-center gap-3">
            <Avatar agent={agent} />
            <span className="text-sm font-medium">{agent.name}</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <ConfirmButton label="Alle Chats löschen" onConfirm={() => onDeleteAllChats(agent.id)} />
            <ConfirmButton label="Gedächtnis zurücksetzen" onConfirm={() => onResetMemory(agent.id)} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Two-step button: the first click asks, the second one acts. */
function ConfirmButton({ label, onConfirm }: { label: string; onConfirm: () => Promise<void> }) {
  const [state, setState] = useState<"idle" | "ask" | "done" | "error">("idle");
  const text = { idle: label, ask: "Wirklich? Nochmal klicken", done: "Erledigt", error: "Fehlgeschlagen" }[state];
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
      className="rounded-lg border border-neutral-200 px-3 py-1.5 text-sm hover:bg-neutral-50 data-[state=ask]:border-red-300 data-[state=ask]:text-red-700 dark:border-neutral-700 dark:hover:bg-neutral-800 dark:data-[state=ask]:text-red-400"
      data-state={state}
    >
      {text}
    </button>
  );
}
