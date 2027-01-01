"use client";

import { useEffect } from "react";
import { isOpenedRemotely, switchAgent } from "@/lib/connection";
import { useT } from "@/lib/i18n";
import { isAgentElsewhere } from "@/lib/pcs";
import { PcAway } from "../pcs/PcAway";
import { StepCard } from "./StepCard";

const RETRY_MS = 3000;

/**
 * Der eingerichtete Agent antwortet nicht, etwa während eines Updates. Die App versucht es von selbst
 * weiter, damit niemand die Verbindung neu eingeben muss.
 */
export function OfflineStep({ onRetry }: { onRetry: () => Promise<void> }) {
  const { t } = useT();

  // Der nächste Versuch beginnt erst, wenn der letzte vorbei ist.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const retry = async () => {
      await onRetry();
      if (!stopped) timer = setTimeout(retry, RETRY_MS);
    };
    timer = setTimeout(retry, RETRY_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [onRetry]);

  if (isAgentElsewhere() && !isOpenedRemotely()) return <PcAway onRetry={() => void onRetry()} />;
  return (
    <StepCard title={t("onboarding.offline.title")} text={t("onboarding.offline.text")}>
      <button className="btn-secondary" onClick={switchAgent}>
        {t("onboarding.connection.change")}
      </button>
    </StepCard>
  );
}
