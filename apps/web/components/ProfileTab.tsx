"use client";

import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { StatusText } from "./agent/shared";
import { useSubmit } from "./agent/useSubmit";
import { Field } from "./onboarding/StepCard";
import { settingsHeading } from "./ui";

/** Der Name, mit dem die Bots die Person ansprechen. Eingeladene Personen benennt der Admin. */
export function ProfileTab() {
  const { t } = useT();
  const me = useMe();
  const [name, setName] = useState(me.name);
  const { saving, hint, submit } = useSubmit();

  function save(event: FormEvent) {
    event.preventDefault();
    void submit(async () => {
      const saved = await api.saveMyName(name);
      setName(saved.name);
      me.rename(saved.name);
    }, t("agent.common.saved"));
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <h3 className={settingsHeading}>{t("common.settings.tab.profile")}</h3>
      <Field label={t("onboarding.name.label")} value={name} maxLength={60} onChange={setName} />
      <p className="text-sm text-fg-muted">{t("onboarding.name.text")}</p>
      <button type="submit" disabled={saving} className="btn-primary">
        {t(saving ? "agent.common.saving" : "agent.common.save")}
      </button>
      <StatusText hint={hint} />
    </form>
  );
}
