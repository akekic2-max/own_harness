"use client";

import { useState, type FormEvent } from "react";
import type { AppClient, CatalogTool } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Field } from "./onboarding/StepCard";

/**
 * Trägt die eigene App des Teams bei einem Dienst wie Slack ein. Der Link legt sie dort fertig
 * ausgefüllt an, hier fehlen nur noch ihre Kennung und ihr Geheimnis.
 */
export function OwnAppForm(props: {
  tool: CatalogTool;
  busy: boolean;
  onSubmit: (client: AppClient) => void;
}) {
  const { t } = useT();
  const [clientId, setClientId] = useState("");
  const [secret, setSecret] = useState("");
  const name = props.tool.name;

  // Der Knopf bleibt auch während der Anmeldung nutzbar: Eine falsche Client ID meldet nur Slack in
  // seinem Fenster, und dann soll man sie gleich verbessern können.
  function submit(event: FormEvent) {
    event.preventDefault();
    props.onSubmit({ client_id: clientId.trim(), client_secret: secret.trim() });
  }

  return (
    <form onSubmit={submit} className="w-full space-y-3">
      <ol className="list-decimal space-y-1 pl-4 text-sm text-fg-muted">
        <li>
          <a
            href={props.tool.app_page}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-accent hover:underline"
          >
            {t("common.tools.ownApp.create", { name })}
          </a>
        </li>
        <li>{t("common.tools.ownApp.copy")}</li>
      </ol>
      <Field label="Client ID" value={clientId} onChange={setClientId} />
      <Field label="Client Secret" value={secret} secret onChange={setSecret} />
      <button type="submit" className="btn-primary">
        {props.busy ? t("common.tools.connecting") : t("common.tools.connect")}
      </button>
    </form>
  );
}
