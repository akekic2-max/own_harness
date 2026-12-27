"use client";

import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { LoadingScreen } from "@/components/LoadingScreen";
import { NewAgentDialog } from "@/components/NewAgentDialog";
import { ToolsView } from "@/components/ToolsView";
import { api, type Agent, type Provider } from "@/lib/api";
import { savedConnection } from "@/lib/connection";
import { useT } from "@/lib/i18n";
import { MeContext, type Me } from "@/lib/me";
import { LAST_AGENT } from "@/lib/useWorkspace";
import { ConnectStep } from "./ConnectStep";
import { ProviderStep } from "./ProviderStep";
import { StepCard } from "./StepCard";

type Step = "checking" | "connect" | "provider" | "wait" | "bot" | "apps";

/**
 * Leads from the first start to a working bot and shows only what is still missing:
 * where the agent runs, the model provider (admin), the own bot, its apps.
 */
export function Onboarding({ onReady }: { onReady: (me: Me) => void }) {
  const { t } = useT();
  const [step, setStep] = useState<Step>("checking");
  const [error, setError] = useState<string | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [canSkipBot, setCanSkipBot] = useState(false);
  const [creating, setCreating] = useState(false);
  const [bot, setBot] = useState<Agent | null>(null);

  const showBotStep = useCallback(async (agents: Agent[]) => {
    setProviders(await api.providers());
    setCanSkipBot(agents.length > 0);
    setStep("bot");
  }, []);

  // Der Server sagt, was noch fehlt. So kann man jederzeit abbrechen und später weitermachen.
  const check = useCallback(async () => {
    const setup = await api.setup();
    const person = { ...setup.person, team: setup.team };
    setMe(person);
    if (!setup.ready) {
      setStep(person.is_admin ? "provider" : "wait");
      return;
    }
    const agents = await api.agents();
    if (agents.some((agent) => agent.owned)) onReady(person);
    else await showBotStep(agents);
  }, [onReady, showBotStep]);

  useEffect(() => {
    if (!savedConnection()) {
      setStep("connect");
      return;
    }
    check().catch((failure: unknown) => {
      setError((failure as Error).message);
      setStep("connect");
    });
  }, [check]);

  const finish = () => me && onReady(me);

  if (step === "checking") return <LoadingScreen />;
  if (step === "connect") return <ConnectStep initialError={error} onConnected={check} />;
  if (step === "provider") {
    return <ProviderStep onDone={async () => showBotStep(await api.agents())} />;
  }
  if (step === "wait") {
    return (
      <StepCard title={t("onboarding.wait.title")} text={t("onboarding.wait.text")}>
        <button className="btn-primary" onClick={() => void check()}>
          {t("onboarding.wait.retry")}
        </button>
      </StepCard>
    );
  }
  if (step === "apps" && bot && me) {
    return (
      <div className="flex h-dvh flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto">
          <MeContext.Provider value={me}>
            <ToolsView agent={bot} />
          </MeContext.Provider>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-stroke bg-raised px-6 py-3">
          <p className="text-sm text-fg-muted">{t("onboarding.apps.text")}</p>
          <button className="btn-primary" onClick={finish}>
            {t("onboarding.apps.done")}
          </button>
        </div>
      </div>
    );
  }
  if (creating) {
    return (
      // Hier gibt es noch keine Seitenleiste, neben der das Fenster Platz lassen müsste.
      <div style={{ "--sidebar-width": "0.5rem" } as CSSProperties} className="tinted min-h-dvh">
        <NewAgentDialog
          providers={providers}
          onClose={() => setCreating(false)}
          onCreated={async (payload) => {
            const created = await api.createAgent(payload);
            localStorage.setItem(LAST_AGENT, created.id);
            setBot(created);
            setStep("apps");
          }}
        />
      </div>
    );
  }
  return (
    <StepCard
      title={t("onboarding.bot.title", { name: me?.name ?? "" })}
      text={t("onboarding.bot.text")}
    >
      <button className="btn-primary" onClick={() => setCreating(true)}>
        {t("onboarding.bot.create")}
      </button>
      {canSkipBot && (
        <button className="btn-secondary" onClick={finish}>
          {t("onboarding.bot.skip")}
        </button>
      )}
    </StepCard>
  );
}
