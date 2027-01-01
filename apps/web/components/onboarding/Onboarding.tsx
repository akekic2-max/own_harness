"use client";

import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { LoadingScreen } from "@/components/LoadingScreen";
import { NewAgentDialog } from "@/components/NewAgentDialog";
import { ToolsView } from "@/components/ToolsView";
import { connectFromLink, joinFromLink } from "@/lib/connect";
import { api, type Agent, type Provider } from "@/lib/api";
import {
  isOpenedRemotely,
  isSwitchingAgent,
  isUnreachable,
  ownUrl,
  savedConnection,
  saveConnection,
} from "@/lib/connection";
import { useT } from "@/lib/i18n";
import { isAgentElsewhere } from "@/lib/pcs";
import { MeContext, type Person } from "@/lib/me";
import { LAST_AGENT } from "@/lib/useWorkspace";
import { ConnectStep } from "./ConnectStep";
import { NameStep } from "./NameStep";
import { PhoneConnectStep } from "./PhoneConnectStep";
import { OfflineStep } from "./OfflineStep";
import { ProviderStep } from "./ProviderStep";
import { ReadyStep } from "./ReadyStep";
import { StepCard } from "./StepCard";
import { WelcomeStep } from "./WelcomeStep";
import { PcAway } from "../pcs/PcAway";
import { withoutTabs } from "../ui";

type Step =
  | "checking"
  | "welcome"
  | "offline"
  | "connect"
  | "locked"
  | "name"
  | "provider"
  | "wait"
  | "bot"
  | "apps"
  | "ready";

// Scheitert das Merken, etwa bei einem älteren Server, ist das kein Grund, die App nicht zu öffnen.
const rememberFinished = () => void api.finishSetup().catch(() => {});

/**
 * Ein neues Fenster kennt noch keine Verbindung. Ist der Agent auf diesem Gerät schon eingerichtet,
 * verbindet es sich von selbst mit ihm. Ein Agent mit Zugangscode lehnt das ab, dann wird gefragt.
 */
async function connectToThisDevice(): Promise<boolean> {
  const setup = await api.setup().catch((failure: unknown) => {
    if (isUnreachable(failure)) throw failure;
    return null;
  });
  if (!setup?.ready && !setup?.finished) return false;
  saveConnection({ url: ownUrl(), code: "", fileToken: setup.file_token });
  return true;
}

/**
 * Führt vom ersten Start zum fertigen Bot: erst die Begrüßung, dann nur, was noch fehlt (Verbindung,
 * Name, Anbieter, eigener Bot, Apps), am Ende der Bot selbst. Wer das schon hinter sich hat, kommt ohne eine
 * Frage in die App.
 */
export function Onboarding({ onReady }: { onReady: (me: Person, withTour?: boolean) => void }) {
  const { t } = useT();
  const [step, setStep] = useState<Step>("checking");
  const [error, setError] = useState<string | null>(null);
  const [me, setMe] = useState<Person | null>(null);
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

  // Der Server sagt, was noch fehlt. So kann man jederzeit abbrechen und später weitermachen. Wer
  // einen eigenen Bot hat, ist auch ohne Vermerk fertig, denn den Vermerk gab es früher nicht. Ganz
  // ohne Bots hätte die App nichts zu zeigen, dann geht es immer beim ersten Bot weiter.
  const check = useCallback(async () => {
    const setup = await api.setup();
    // Mit einem neuen Zugangscode ändert sich auch der Schlüssel für Bilder und Downloads.
    const saved = savedConnection();
    if (saved && saved.fileToken !== setup.file_token) saveConnection({ ...saved, fileToken: setup.file_token });
    const person = { ...setup.person, team: setup.team };
    setMe(person);
    if (setup.named === false) {
      setStep("name");
      return;
    }
    if (!setup.ready) {
      setStep(person.is_admin ? "provider" : "wait");
      return;
    }
    const agents = await api.agents();
    const finished = setup.finished || agents.some((agent) => agent.owned);
    if (!finished || agents.length === 0) {
      await showBotStep(agents);
      return;
    }
    if (!setup.finished) rememberFinished();
    onReady(person);
  }, [onReady, showBotStep]);

  // Hat man auf „Anderen Agent verbinden“ getippt, geht es ohne Begrüßung zur Auswahl.
  const start = useCallback(async () => {
    try {
      // Auf dem Handy ist die Einrichtung längst erledigt, dort fehlt höchstens der Zugangscode. Wer eingeladen
      // wurde, bekommt ihn hier und richtet danach den eigenen Workspace ein.
      if (isOpenedRemotely()) {
        await joinFromLink();
        if ((await connectFromLink()) || savedConnection()) await check();
        else setStep("connect");
        return;
      }
      if (savedConnection() || (!isSwitchingAgent() && (await connectToThisDevice()))) await check();
      else setStep(isSwitchingAgent() ? "connect" : "welcome");
    } catch (failure) {
      // Die Verbindung selbst stimmt, wenn nur niemand antwortet. Dann wird gewartet statt gefragt.
      const unreachable = isUnreachable(failure);
      setError(unreachable ? null : (failure as Error).message);
      if (unreachable) setStep("offline");
      else setStep(isAgentElsewhere() && !isOpenedRemotely() ? "locked" : "connect");
    }
  }, [check]);

  useEffect(() => void start(), [start]);

  // Ging nur die Anmeldung beim Abo verloren, ist die übrige Einrichtung längst erledigt.
  const afterProvider = async () => {
    if ((await api.setup()).finished) await check();
    else await showBotStep(await api.agents());
  };

  const finish = (withTour = false) => {
    if (!me) return;
    rememberFinished();
    onReady(me, withTour);
  };

  if (step === "checking") return <LoadingScreen />;
  if (step === "welcome") return <WelcomeStep onNext={() => setStep("connect")} />;
  if (step === "locked") return <PcAway locked />;
  if (step === "offline") return <OfflineStep onRetry={start} />;
  if (step === "connect") {
    const Step = isOpenedRemotely() ? PhoneConnectStep : ConnectStep;
    return <Step initialError={error} onConnected={check} />;
  }
  if (step === "name") return <NameStep onSaved={check} />;
  if (step === "provider") {
    return <ProviderStep onDone={afterProvider} />;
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
          <MeContext.Provider value={{ ...me, rename: () => {} }}>
            <ToolsView agent={bot} />
          </MeContext.Provider>
        </div>
        <div className="flex items-center justify-between gap-4 px-6 py-3">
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
      // Hier gibt es noch keine Seitenleiste und keine Tabs. Darum hält das Fenster nur den kleinen
      // Abstand zum Rand und lässt oben die Fensterknöpfe der App frei.
      <div
        style={{ ...withoutTabs, "--sidebar-width": "var(--frame-gap)" } as CSSProperties}
        className="min-h-dvh"
      >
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
  // Wer eingeladen wurde, kommt in eine bestehende Firma und richtet dort den eigenen Workspace ein.
  const text = me?.team && !me.is_admin ? "workspace" : "bot";
  return (
    <StepCard
      title={t(`onboarding.${text}.title`, { name: me?.name ?? "" })}
      text={t(`onboarding.${text}.text`)}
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
