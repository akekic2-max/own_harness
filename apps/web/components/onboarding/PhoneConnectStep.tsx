"use client";

import { useState, type FormEvent } from "react";
import { connectTo } from "@/lib/connect";
import { isAppWindow, isUnreachable } from "@/lib/connection";
import { useT } from "@/lib/i18n";
import { accessCode } from "@/lib/pcs";
import { Field, StepCard } from "./StepCard";

/**
 * Auf dem Handy und in der App zu einem Server steht die Adresse schon fest, es fehlt nur der
 * Zugangscode. Statt ihm geht auch der kurze Code, den ein anderes Gerät unter „Geräte“ zeigt.
 */
export function PhoneConnectStep(props: {
  initialError: string | null;
  onConnected: () => Promise<void>;
}) {
  const { t } = useT();
  const device = isAppWindow() ? "server" : "phone";
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(props.initialError);

  async function connect(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const url = window.location.origin;
      // Der eingetippte Code ist danach verbraucht. Bricht die Verbindung ab, gilt beim nächsten Versuch der richtige.
      const access = await accessCode(url, code.trim());
      setCode(access);
      await connectTo(url, access);
      await props.onConnected();
    } catch (failure) {
      setError(isUnreachable(failure) ? t("onboarding.phone.unreachable") : (failure as Error).message);
      setBusy(false);
    }
  }

  return (
    <StepCard
      title={t(`onboarding.${device}.connect`)}
      text={t(`onboarding.${device}.codeHint`)}
    >
      <form onSubmit={(event) => void connect(event)} className="w-full space-y-4">
        <Field label={t("onboarding.connect.code")} value={code} secret onChange={setCode} />
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <button type="submit" disabled={busy} className="btn-primary">
          {busy ? t("onboarding.connect.busy") : t("onboarding.connect.go")}
        </button>
      </form>
    </StepCard>
  );
}
