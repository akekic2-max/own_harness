"use client";

import { useEffect, useState } from "react";
import { api, type Provider } from "@/lib/api";
import { useT, type MessageKey } from "@/lib/i18n";
import { ProviderKeyForm } from "./KeyForm";
import { PlanSignIn } from "./PlanSignIn";
import { StepCard } from "./StepCard";

/** Welche Abos zur Wahl stehen, hängt davon ab, wo der Agent läuft und wer ihn nutzt. Der Text sagt warum. */
function introduction(plans: Provider[]): MessageKey {
  if (plans.some((entry) => entry.key === "claude-code")) return "onboarding.provider.text";
  return plans.length > 0 ? "onboarding.provider.textServer" : "onboarding.provider.textTeam";
}

/** The admin picks who delivers the AI model, connects it and chooses the default model. */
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
        setProviders(all);
        choose(all.find((entry) => !entry.needs_key) ?? all[0]);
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

  // Ein Anbieter ist jetzt verbunden, sein Eintrag in der Liste wird ersetzt.
  function update(changed: Provider) {
    setProviders((list) => list.map((item) => (item.key === changed.key ? changed : item)));
    choose(changed);
  }

  const provider = providers.find((entry) => entry.key === selected);
  const plans = providers.filter((entry) => !entry.needs_key);
  // Abos zuerst, denn wer eines hat, braucht nichts weiter.
  const groups = [
    { title: t("onboarding.provider.plans"), entries: plans },
    { title: t("onboarding.provider.keys"), entries: providers.filter((entry) => entry.needs_key) },
  ].filter((group) => group.entries.length > 0);
  return (
    <StepCard title={t("onboarding.provider.title")} text={t(introduction(plans))}>
      {groups.map((group) => (
        <fieldset key={group.title} className="w-full">
          <legend className="text-sm font-medium">{group.title}</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {group.entries.map((entry) => (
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
        </fieldset>
      ))}
      {provider && !provider.needs_key && (
        <div className="w-full space-y-2 text-sm">
          <p className="text-fg-muted">{provider.description}</p>
          {provider.hint && <p>{provider.hint}</p>}
        </div>
      )}
      {/* Ob ein ChatGPT-Konto sein Abo nutzen darf, zeigt sich manchmal erst beim Test. Darum bleibt das
          Abmelden sichtbar. */}
      {provider && !provider.needs_key && (provider.status !== "ready" || provider.key === "chatgpt") && (
        <PlanSignIn key={provider.key} provider={provider} onChanged={update} />
      )}
      {provider?.needs_key && provider.status !== "ready" && (
        <ProviderKeyForm
          key={provider.key}
          provider={provider}
          onSaved={update}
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
