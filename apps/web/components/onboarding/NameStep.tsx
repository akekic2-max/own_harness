"use client";

import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Field, StepCard } from "./StepCard";

/** Fragt, wie die Bots die Person nennen sollen. Den Namen kennt vorher niemand. */
export function NameStep({ onSaved }: { onSaved: () => Promise<void> }) {
  const { t } = useT();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.saveMyName(name);
      await onSaved();
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  }

  return (
    <StepCard title={t("onboarding.name.title")} text={t("onboarding.name.text")}>
      <form onSubmit={(event) => void save(event)} className="w-full space-y-3">
        <Field label={t("onboarding.name.label")} value={name} maxLength={60} onChange={setName} />
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <button type="submit" disabled={busy} className="btn-primary">
          {t("onboarding.name.go")}
        </button>
      </form>
    </StepCard>
  );
}
