"use client";

import { useState, type FormEvent } from "react";
import { connectTo } from "@/lib/connect";
import { agentUrl, isUnreachable, ownUrl } from "@/lib/connection";
import { useT } from "@/lib/i18n";
import { Field, StepCard } from "./StepCard";
import { choiceCard } from "../ui";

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
    const url = place === "device" ? ownUrl() : agentUrl(address);
    if (!url) {
      setError(t("onboarding.connect.badAddress"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await connectTo(url, place === "device" ? "" : code.trim());
      await props.onConnected();
    } catch (failure) {
      setError(isUnreachable(failure) ? t(`onboarding.connect.unreachable.${place}`) : (failure as Error).message);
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
            className={`w-full p-4 text-left ${choiceCard}`}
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
      </form>
    </StepCard>
  );
}
