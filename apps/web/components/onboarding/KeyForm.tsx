"use client";

import { useState, type FormEvent } from "react";
import { api, type Provider } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Field } from "./StepCard";

const KEY_PAGES: Record<string, string> = {
  opencode: "https://opencode.ai/auth",
  anthropic: "https://platform.claude.com/settings/keys",
  gemini: "https://aistudio.google.com/apikey",
};

/** Enter a provider's API key; the agent checks it with the provider before saving it. */
export function KeyForm(props: { provider: Provider; onSaved: (provider: Provider) => void }) {
  const { t } = useT();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      props.onSaved(await api.saveProviderKey(props.provider.key, key));
      setKey("");
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void save(event)} className="w-full space-y-3">
      <Field
        label={t("onboarding.key.label", { name: props.provider.label })}
        value={key}
        secret
        onChange={setKey}
      />
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div className="flex items-center gap-4">
        <button type="submit" disabled={busy} className="btn-primary">
          {busy ? t("onboarding.key.checking") : t("onboarding.key.save")}
        </button>
        <a
          href={KEY_PAGES[props.provider.key]}
          target="_blank"
          rel="noreferrer"
          className="text-sm font-medium text-accent hover:underline"
        >
          {t("onboarding.key.get")}
        </a>
      </div>
    </form>
  );
}
