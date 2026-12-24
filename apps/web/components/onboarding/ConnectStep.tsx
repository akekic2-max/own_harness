"use client";

import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { agentUrl, forgetConnection, LOCAL_URL, saveConnection } from "@/lib/connection";
import { desktop } from "@/lib/desktop";
import { useT } from "@/lib/i18n";
import { Field, StepCard } from "./StepCard";

type Place = "device" | "server";

const PLACES: Place[] = ["device", "server"];

/** Where does the agent run? Only a server needs an address and an access code. */
export function ConnectStep(props: {
  initialError: string | null;
  onConnected: () => Promise<void>;
}) {
  const { t } = useT();
  const [place, setPlace] = useState<Place>("device");
  const [address, setAddress] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(props.initialError);

  async function connect(event: FormEvent) {
    event.preventDefault();
    const url = place === "device" ? LOCAL_URL : agentUrl(address);
    if (!url) {
      setError(t("onboarding.connect.badAddress"));
      return;
    }
    setBusy(true);
    setError(null);
    const target = { url, code: place === "device" ? "" : code.trim(), fileToken: "" };
    try {
      if (place === "device") await desktop()?.startAgent();
      saveConnection(target);
      const { file_token } = await api.setup();
      saveConnection({ ...target, fileToken: file_token });
      await props.onConnected();
    } catch (failure) {
      forgetConnection();
      // Der Browser meldet eine nicht erreichbare Adresse nur als TypeError ohne Grund.
      const unreachable = failure instanceof TypeError;
      setError(unreachable ? t(`onboarding.connect.unreachable.${place}`) : (failure as Error).message);
      setBusy(false);
    }
  }

  return (
    <StepCard title={t("onboarding.connect.title")}>
      <form onSubmit={(event) => void connect(event)} className="w-full space-y-3">
        {PLACES.map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setPlace(key)}
            aria-pressed={place === key}
            className="w-full rounded-xl border border-stroke bg-card p-4 text-left hover:border-stroke-strong aria-pressed:border-accent"
          >
            <span className="block text-sm font-semibold">{t(`onboarding.connect.${key}`)}</span>
            <span className="mt-1 block text-sm text-fg-muted">
              {t(`onboarding.connect.${key}.text`)}
            </span>
          </button>
        ))}
        {place === "server" && (
          <>
            <Field
              label={t("onboarding.connect.address")}
              value={address}
              placeholder="100.64.0.1"
              onChange={setAddress}
            />
            <Field label={t("onboarding.connect.code")} value={code} secret onChange={setCode} />
          </>
        )}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <button type="submit" disabled={busy} className="btn-primary">
          {busy ? t("onboarding.connect.busy") : t("onboarding.connect.go")}
        </button>
        {busy && place === "device" && desktop() && (
          <p className="text-sm text-fg-muted">{t("onboarding.connect.installing")}</p>
        )}
      </form>
    </StepCard>
  );
}
