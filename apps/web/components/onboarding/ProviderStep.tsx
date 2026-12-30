"use client";

import { useEffect, useState } from "react";
import { api, type Provider } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { ProviderKeyForm } from "./KeyForm";
import { StepCard } from "./StepCard";

/** The admin picks who delivers the AI model, enters the key and chooses the default model. */
export function ProviderStep({ onDone }: { onDone: () => Promise<void> }) {
  const { t } = useT();
  const [providers, setProviders] = useState<Provider[]>([]);
  const [selected, setSelected] = useState("");
  const [model, setModel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .providers()
      .then((all) => {
        // Ohne Schlüssel geht nur das Chatten. Markenprofil und Kurator brauchen immer einen.
        const list = all.filter((entry) => entry.needs_key);
        setProviders(list);
        choose(list[0]);
      })
      .catch((failure: unknown) => setError((failure as Error).message));
  }, []);

  // Schlägt das empfohlene Modell vor. Gibt es das nicht, das erste in der Liste.
  function choose(provider: Provider) {
    const ids = provider.models.map((entry) => entry.id);
    setSelected(provider.key);
    setModel(ids.includes(provider.recommended) ? provider.recommended : (ids[0] ?? ""));
    setError(null);
  }

  async function tryModel() {
    setBusy(true);
    setError(null);
    try {
      await api.saveDefaultModel({ provider: selected, model });
      await onDone();
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  }

  const provider = providers.find((entry) => entry.key === selected);
  return (
    <StepCard title={t("onboarding.provider.title")} text={t("onboarding.provider.text")}>
      <div className="grid w-full gap-2 sm:grid-cols-3">
        {providers.map((entry) => (
          <button
            key={entry.key}
            type="button"
            aria-pressed={selected === entry.key}
            onClick={() => choose(entry)}
            className="rounded-xl border border-stroke bg-card px-3 py-2.5 text-sm font-semibold hover:border-stroke-strong aria-pressed:border-accent"
          >
            {entry.label}
          </button>
        ))}
      </div>
      {provider && provider.status !== "ready" && (
        <ProviderKeyForm
          key={provider.key}
          provider={provider}
          onSaved={(saved) => {
            setProviders((list) => list.map((item) => (item.key === saved.key ? saved : item)));
            choose(saved);
          }}
        />
      )}
      {provider?.status === "ready" && (
        <div className="w-full space-y-3">
          <label className="block text-sm font-medium">
            {t("onboarding.provider.model")}
            <select
              value={model}
              onChange={(event) => setModel(event.target.value)}
              className="focus-field mt-1.5 w-full rounded-lg border border-stroke bg-field px-3 py-2 text-sm font-normal"
            >
              {provider.models.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.label}
                </option>
              ))}
            </select>
          </label>
          <button className="btn-primary" disabled={busy || !model} onClick={() => void tryModel()}>
            {busy ? t("onboarding.provider.testing") : t("onboarding.provider.go")}
          </button>
        </div>
      )}
      {error && <p role="alert" className="w-full text-sm text-danger">{error}</p>}
    </StepCard>
  );
}
