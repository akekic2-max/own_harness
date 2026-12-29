"use client";

import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { LoadingScreen } from "@/components/LoadingScreen";
import { NewAgentDialog } from "@/components/NewAgentDialog";
import { ToolsView } from "@/components/ToolsView";
import { api, type Agent, type Provider } from "@/lib/api";
import { isSwitchingAgent, LOCAL_URL, savedConnection, saveConnection } from "@/lib/connection";
import { useT } from "@/lib/i18n";
import { MeContext, type Me } from "@/lib/me";
import { LAST_AGENT } from "@/lib/useWorkspace";
import { ConnectStep } from "./ConnectStep";
import { OfflineStep } from "./OfflineStep";
import { ProviderStep } from "./ProviderStep";
import { ReadyStep } from "./ReadyStep";
import { StepCard } from "./StepCard";
import { WelcomeStep } from "./WelcomeStep";

type Step =
  | "checking"
  | "welcome"
  | "offline"
  | "connect"
  | "provider"
  | "wait"
  | "bot"
  | "apps"
  | "ready";

/**
 * Führt vom ersten Start zum fertigen Bot: erst die Begrüßung, dann nur, was noch fehlt (Verbindung,
 * Anbieter, eigener Bot, Apps), am Ende der Bot selbst. Wer das schon hinter sich hat, kommt ohne eine
 * Frage in die App.
 */
export function Onboarding({ onReady }: { onReady: (me: Me, withTour?: boolean) => void }) {
  const { t } = useT();
  const [step, setStep] = useState<Step>("checking");
  const [error, setError] = useState<string | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [existingBots, setExistingBots] = useState<Agent[]>([]);
  const [creating, setCreating] = useState(false);
  const [bot, setBot] = useState<Agent | null>(null);

  const showBotStep = useCallback(async (agents: Agent[]) => {
    setProviders(await api.providers());
    setExistingBots(agents);
    setStep("bot");
  }, []);

  // Merkt sich den gezeigten Bot, damit die App danach mit genau ihm öffnet.
  const showReady = useCallback((agent: Agent) => {
    localStorage.setItem(LAST_AGENT, agent.id);
    setBot(agent);
    setStep("ready");
  }, []);

  // Scheitert das Merken, etwa bei einem älteren Server, ist das kein Grund, die App nicht zu öffnen.
  const open = useCallback((person: Me, withTour = false) => {
    void api.finishSetup().catch(() => {});
    onReady(person, withTour);
  }, [onReady]);

  // Der Server sagt, was noch fehlt. So kann man jederzeit abbrechen und später weitermachen. Wer
  // einen eigenen Bot hat, ist auch ohne Vermerk fertig, denn den Vermerk gab es früher nicht. Ganz
  // ohne Bots hätte die App nichts zu zeigen, dann geht es immer beim ersten Bot weiter.
  const check = useCallback(async () => {
    const setup = await api.setup();
    const person = { ...setup.person, team: setup.team };
    setMe(person);
    if (!setup.ready) {
      setStep(person.is_admin ? "provider" : "wait");
      return;
    }
    const agents = await api.agents();
    const finished = setup.finished || agents.some((agent) => agent.owned);
    if (finished && agents.length > 0) open(person);
    else await showBotStep(agents);
  }, [open, showBotStep]);

  // Ein neues Fenster kennt noch keine Verbindung. Ist der Agent auf diesem Gerät schon
  // eingerichtet, verbindet es sich von selbst mit ihm.
  const start = useCallback(async () => {
    if (isSwitchingAgent()) {
      setStep("connect");
      return;
    }
    if (!savedConnection()) {
      const local = await api.setup().catch(() => null);
      if (!local?.ready) {
        setStep("welcome");
        return;
      }
      saveConnection({ url: LOCAL_URL, code: "", fileToken: local.file_token });
    }
    try {
      await check();
    } catch (failure) {
      // Der Browser meldet einen nicht erreichbaren Agent nur als TypeError. Die Verbindung selbst
      // stimmt dann, also wird gewartet statt neu gefragt.
      const unreachable = failure instanceof TypeError;
      setError(unreachable ? null : (failure as Error).message);
      setStep(unreachable ? "offline" : "connect");
    }
  }, [check]);

  useEffect(() => void start(), [start]);

  const finish = (withTour = false) => me && open(me, withTour);

  if (step === "checking") return <LoadingScreen />;
  if (step === "welcome") return <WelcomeStep onNext={() => setStep("connect")} />;
  if (step === "offline") return <OfflineStep onRetry={start} />;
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
          <button className="btn-primary" onClick={() => showReady(bot)}>
            {t("onboarding.apps.done")}
          </button>
        </div>
      </div>
    );
  }
  if (step === "ready" && bot) {
    return <ReadyStep bot={bot} onStart={() => finish()} onTour={() => finish(true)} />;
  }
  if (creating) {
    return (
      // Hier gibt es noch keine Seitenleiste, neben der das Fenster Platz lassen müsste.
      <div style={{ "--sidebar-width": "0px" } as CSSProperties} className="tinted min-h-dvh">
        <NewAgentDialog
          providers={providers}
          onClose={() => setCreating(false)}
          onCreated={async (payload) => {
            const created = await api.createAgent(payload);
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
      {existingBots.length > 0 && (
        <button className="btn-secondary" onClick={() => showReady(existingBots[0])}>
          {t("onboarding.bot.skip")}
        </button>
      )}
    </StepCard>
  );
}
