"use client";

import { useState, type FormEvent } from "react";
import { api, type Agent, type AppClient, type CatalogTool } from "@/lib/api";
import { signIn } from "@/lib/appLogin";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { Field } from "./onboarding/StepCard";
import { OwnAppForm } from "./OwnAppForm";

/**
 * Fügt den Bot hinzu. Normalerweise genügt die Anmeldung bei Slack. Beim allerersten Mal legt der
 * Admin die Slack-App des Teams an. Erlaubt Slack das im Workspace nicht, bleibt der Weg mit zwei
 * Schlüsseln.
 */
export function JoinSlack(props: {
  agent: Agent;
  app: CatalogTool;
  link: string;
  onAppSaved: () => Promise<void>;
  onJoined: () => Promise<void>;
}) {
  const { t } = useT();
  const { is_admin: isAdmin } = useMe();
  const [form, setForm] = useState<"app" | "tokens" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { agent, app } = props;

  // Der Knopf bleibt nutzbar: Schließt jemand das Fenster von Slack, kann man gleich neu beginnen.
  async function join(client?: AppClient) {
    setBusy(true);
    setError(null);
    try {
      const signedIn = await signIn(
        async () => {
          if (client) {
            await api.saveAppClient(app.key, client);
            await props.onAppSaved();
          }
          return api.startSlackLogin(agent.id);
        },
        (result) => api.finishSlackLogin(agent.id, result),
      );
      if (signedIn) await props.onJoined();
      else setError(t("common.slack.notSignedIn"));
    } catch (failure) {
      setError((failure as Error).message);
    }
    setBusy(false);
  }

  if (!app.app_saved && !isAdmin) {
    return <p className="text-sm">{t("common.slack.needsAdmin")}</p>;
  }
  return (
    <>
      {form === null && (
        <button
          type="button"
          onClick={() => (app.app_saved ? void join() : setForm("app"))}
          className="btn-secondary"
        >
          {t(busy ? "common.slack.adding" : "common.slack.add")}
        </button>
      )}
      {/* Steht unter der Zeile mit dem Knopf, sobald es etwas zu zeigen gibt. */}
      <div className="max-w-lg basis-full space-y-3 empty:hidden">
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        {form === "app" && (
          <>
            <p className="text-sm">{t(app.app_saved ? "common.slack.changeApp.text" : "common.slack.once")}</p>
            <OwnAppForm tool={app} busy={busy} onSubmit={(client) => void join(client)} />
          </>
        )}
        {form === "tokens" && (
          <TokenForm agent={agent} link={props.link} onSaved={props.onJoined} />
        )}
        {form !== null && (
          <button
            type="button"
            onClick={() => setForm(null)}
            className="text-sm text-fg-muted hover:text-fg hover:underline"
          >
            {t("common.slack.back")}
          </button>
        )}
        {app.app_saved && form === null && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-fg-muted">
            {isAdmin && (
              <button type="button" onClick={() => setForm("app")} className="hover:text-fg hover:underline">
                {t("common.slack.changeApp")}
              </button>
            )}
            <button type="button" onClick={() => setForm("tokens")} className="hover:text-fg hover:underline">
              {t("common.slack.withKeys")}
            </button>
          </div>
        )}
      </div>
    </>
  );
}

/** Führt durch das Anlegen in Slack und nimmt die zwei Schlüssel von dort entgegen. */
function TokenForm(props: { agent: Agent; link: string; onSaved: () => Promise<void> }) {
  const { t } = useT();
  const [botToken, setBotToken] = useState("");
  const [appToken, setAppToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.joinSlack(props.agent.id, { bot_token: botToken.trim(), app_token: appToken.trim() });
      await props.onSaved();
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void save(event)} className="max-w-lg space-y-4">
      <p className="text-sm">
        1.{" "}
        <a
          href={props.link}
          target="_blank"
          rel="noreferrer"
          className="font-medium text-accent hover:underline"
        >
          {t("common.slack.create")}
        </a>
        <span className="block text-fg-muted">{t("common.slack.create.text")}</span>
      </p>
      <div className="text-sm">
        <p>2. {t("common.slack.botToken.text")}</p>
        <Field label="Bot User OAuth Token" value={botToken} placeholder="xoxb-…" secret onChange={setBotToken} />
      </div>
      <div className="text-sm">
        <p>3. {t("common.slack.appToken.text")}</p>
        <Field label="App-Level Token" value={appToken} placeholder="xapp-…" secret onChange={setAppToken} />
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <button type="submit" disabled={busy} className="btn-primary">
        {t(busy ? "common.slack.adding" : "common.slack.add")}
      </button>
    </form>
  );
}
