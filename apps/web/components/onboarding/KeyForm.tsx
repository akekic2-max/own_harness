"use client";

import { useState, type FormEvent } from "react";
import { api, type Provider } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Field } from "./StepCard";

const PROVIDER_KEY_PAGES: Record<string, string> = {
  opencode: "https://opencode.ai/auth",
  anthropic: "https://platform.claude.com/settings/keys",
  openai: "https://platform.openai.com/api-keys",
  gemini: "https://aistudio.google.com/apikey",
};

/** Enter the API key of a model provider. */
export function ProviderKeyForm(props: {
  provider: Provider;
  onSaved: (provider: Provider) => void;
}) {
  const { key, label } = props.provider;
  return (
    <KeyForm
      name={label}
      keyPage={PROVIDER_KEY_PAGES[key]}
      onSave={async (value) => props.onSaved(await api.saveProviderKey(key, value))}
    />
  );
}

/** Enter an API key; `onSave` has the agent check it with the service before saving it. */
export function KeyForm(props: {
  name: string;
  keyPage: string;
  onSave: (key: string) => Promise<void>;
}) {
  const { t } = useT();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await props.onSave(key.trim());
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
        label={t("onboarding.key.label", { name: props.name })}
        value={key}
        secret
        onChange={setKey}
      />
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="submit" disabled={busy} className="btn-primary">
          {busy ? t("onboarding.key.checking") : t("onboarding.key.save")}
        </button>
        <a
          href={props.keyPage}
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
