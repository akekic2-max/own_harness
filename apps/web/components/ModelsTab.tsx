"use client";

import { useState } from "react";
import type { Agent, ModelChoice, Provider } from "@/lib/api";
import { isOpenedRemotely } from "@/lib/connection";
import { useT, type MessageKey } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { ActionRow } from "./ActionRow";
import { Avatar } from "./Avatar";
import { EffortSelect } from "./EffortSelect";
import { RefreshIcon } from "./Icons";
import { ModelSelect } from "./ModelSelect";
import { ProviderLogo } from "./ProviderLogo";
import { ProviderKeyForm } from "./onboarding/KeyForm";
import { PlanSignIn } from "./onboarding/PlanSignIn";
import { listRow, settingsHeading } from "./ui";

type Props = {
  agents: Agent[];
  providers: Provider[];
  checking: boolean;
  onRefreshProviders: () => void;
  onSetModel: (agentId: string, choice: ModelChoice) => Promise<void>;
};

/** Oben die KI-Anbieter mit ihren Zugängen, darunter das Modell für jeden Bot. */
export function ModelsTab({ agents, providers, checking, onRefreshProviders, onSetModel }: Props) {
  const { t } = useT();
  return (
    <>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className={settingsHeading}>{t("common.settings.providers.title")}</h2>
        <button
          type="button"
          onClick={onRefreshProviders}
          disabled={checking}
          className="btn-secondary flex items-center gap-2"
        >
          <RefreshIcon className={`h-4 w-4 ${checking ? "animate-spin" : ""}`} />
          {t(checking ? "common.settings.providers.checking" : "common.settings.providers.refresh")}
        </button>
      </div>
      <ul>
        {providers.map((provider) => (
          <ProviderRow key={provider.key} provider={provider} onChanged={onRefreshProviders} />
        ))}
      </ul>
      {providers.length === 0 && (
        <p className="text-fg-muted">
          {t(checking ? "common.settings.providers.checkingList" : "common.settings.providers.empty")}
        </p>
      )}

      <h2 className="mt-7.5 mb-1 text-2xl font-semibold">{t("common.settings.models.title")}</h2>
      <p className="mb-2 text-fg-muted">{t("common.settings.models.description")}</p>
      <ul>
        {agents.map((agent) => {
          const choice = {
            value: agent.model,
            providers,
            onChange: (model: ModelChoice) => void onSetModel(agent.id, model),
            variant: "field",
            placement: "down",
          } as const;
          return (
            <li key={agent.id} className={`min-h-16.5! flex-wrap py-1.5! ${listRow}`}>
              <Avatar agent={agent} size={46} />
              <span className="min-w-0 flex-1 text-row font-semibold">{agent.name}</span>
              <ModelSelect {...choice} label={t("common.settings.models.forAgent", { name: agent.name })} />
              <EffortSelect {...choice} />
            </li>
          );
        })}
      </ul>
    </>
  );
}

const STATUS: Record<Provider["status"], MessageKey> = {
  ready: "common.settings.providers.ready",
  login: "common.settings.providers.login",
  sign_in: "common.settings.providers.signIn",
  missing: "common.settings.providers.missing",
};

/** Ein Anbieter mit seinem Zustand. Zugänge ändern darf nur der Admin. */
function ProviderRow({ provider, onChanged }: { provider: Provider; onChanged: () => void }) {
  const { t } = useT();
  const me = useMe();
  const [keyOpen, setKeyOpen] = useState(false);
  const ready = provider.status === "ready";
  // OpenAI schickt nach der Anmeldung zurück an „localhost“, und das gibt es auf dem Handy nicht.
  const plan = me.is_admin && provider.key === "chatgpt";
  const onlyOnComputer = plan && isOpenedRemotely();

  return (
    <li title={provider.description}>
      <ActionRow
        icon={<ProviderLogo provider={provider.key} label={provider.label} />}
        title={provider.label}
        text={<p className={ready ? "font-medium text-success" : ""}>{t(STATUS[provider.status])}</p>}
      >
        {plan && !onlyOnComputer && <PlanSignIn provider={provider} onChanged={onChanged} />}
        {me.is_admin && provider.needs_key && (
          <button
            type="button"
            aria-expanded={keyOpen}
            onClick={() => setKeyOpen(!keyOpen)}
            className="btn-secondary"
          >
            {t(ready ? "onboarding.key.replace" : "onboarding.key.add")}
          </button>
        )}
      </ActionRow>
      {(provider.hint || onlyOnComputer || keyOpen) && (
        <div className="space-y-3 pb-4 text-fg-muted sm:pl-15.5">
          {provider.hint && (
            <p>
              <CodeSpans text={provider.hint} />
            </p>
          )}
          {onlyOnComputer && <p>{t("onboarding.phone.planOnComputer")}</p>}
          {keyOpen && (
            <ProviderKeyForm
              provider={provider}
              onSaved={() => {
                setKeyOpen(false);
                onChanged();
              }}
            />
          )}
        </div>
      )}
    </li>
  );
}

/** Zeigt Stellen in `Backticks` als Code, etwa einen Befehl. */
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
