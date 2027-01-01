"use client";

import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Field } from "./onboarding/StepCard";

const MACHINES = "https://login.tailscale.com/admin/machines";

/**
 * Der Link, mit dem Tailscale neue Personen zum Server lässt. Man holt ihn einmal dort ab, danach steckt er in jeder
 * Einladung.
 */
export function ShareLinkForm({ saved, onSaved }: { saved: string | null; onSaved: () => Promise<void> }) {
  const { t } = useT();
  const [link, setLink] = useState(saved ?? "");
  const [error, setError] = useState<string | null>(null);

  async function save(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await api.saveShareLink(link.trim());
      await onSaved();
    } catch (failure) {
      setError((failure as Error).message);
    }
  }

  return (
    <details open={!saved} className="mt-4 rounded-2xl surface px-4 py-3">
      <summary className="cursor-pointer text-sm font-medium">
        {t(saved ? "onboarding.share.done" : "onboarding.share.title")}
      </summary>
      <p className="mt-2 text-sm text-fg-muted">
        {t("onboarding.share.text")}{" "}
        <a href={MACHINES} target="_blank" rel="noreferrer" className="font-semibold text-fg underline">
          {t("onboarding.share.open")}
        </a>
      </p>
      <form onSubmit={(event) => void save(event)} className="mt-3 flex items-end gap-2">
        <Field
          label={t("onboarding.share.link")}
          value={link}
          placeholder="https://login.tailscale.com/…"
          onChange={setLink}
        />
        <button type="submit" disabled={link.trim() === (saved ?? "")} className="btn-secondary">
          {t("onboarding.share.save")}
        </button>
      </form>
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
    </details>
  );
}
