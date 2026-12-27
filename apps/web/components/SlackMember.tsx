"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  api,
  type Agent,
  type AppClient,
  type CatalogTool,
  type SlackMembership,
} from "@/lib/api";
import { signIn } from "@/lib/appLogin";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { Field } from "./onboarding/StepCard";
import { OwnAppForm } from "./OwnAppForm";

const CHECK_MS = 3000;

/** Macht den Bot zum Mitglied im Slack-Workspace, sodass man ihn dort mit @ anschreiben kann. */
export function SlackMember(props: {
  agent: Agent;
  /** Die Slack-App des Teams. Sie legt für jeden Bot eine eigene an. */
  app: CatalogTool;
  onAppSaved: () => Promise<void>;
}) {
  const { agent } = props;
  const { t } = useT();
  const [slack, setSlack] = useState<SlackMembership | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(
    async () => {
      try {
        setSlack(await api.slack(agent.id));
        setError(null);
      } catch (failure) {
        setError((failure as Error).message);
      }
    },
    [agent.id],
  );
  // Ob der Code in Slack angekommen ist oder die Verbindung steht, erfährt die Seite nur durch Nachfragen.
  const unsettled = slack?.member === true && (slack.code !== null || !slack.online);
  useEffect(() => {
    void refresh();
    if (!unsettled) return;
    const timer = setInterval(() => void refresh(), CHECK_MS);
    return () => clearInterval(timer);
  }, [refresh, unsettled]);

  async function remove() {
    try {
      await api.leaveSlack(agent.id);
      await refresh();
    } catch (failure) {
      setError((failure as Error).message);
    }
  }

  if (!slack) return error && <p className="mt-4 text-sm text-danger">{error}</p>;
  return (
    <section className="mt-6 rounded-xl surface p-4">
      <h2 className="text-sm font-semibold">{t("common.slack.title", { name: agent.name })}</h2>
      <p className="mt-1 text-sm text-fg-muted">
        {slack.member && !slack.code
          ? t("common.slack.ready", { name: agent.name })
          : t("common.slack.text")}
      </p>
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
      {slack.member && !slack.online && (
        <p className="mt-2 text-sm text-warning">{t("common.slack.offline")}</p>
      )}
      {slack.code && (
        <div className="mt-3 text-sm">
          <p>{t("common.slack.sendCode", { name: agent.name })}</p>
          <code className="mt-2 inline-block rounded-lg bg-active px-3 py-1.5 text-base font-semibold select-all">
            {slack.code}
          </code>
        </div>
      )}
      <div className="mt-3">
        {slack.member ? (
          <button
            type="button"
            onClick={() => void remove()}
            className="rounded-lg px-3 py-1.5 text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg"
          >
            {t("common.slack.remove")}
          </button>
        ) : (
          <JoinSlack {...props} link={slack.create_link} onJoined={refresh} />
        )}
      </div>
    </section>
  );
}

/**
 * Fügt den Bot hinzu. Normalerweise genügt die Anmeldung bei Slack. Beim allerersten Mal legt der
 * Admin die Slack-App des Teams an. Erlaubt Slack das im Workspace nicht, bleibt der Weg mit zwei
 * Schlüsseln.
 */
function JoinSlack(props: {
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
      await signIn(
        async () => {
          if (client) {
            await api.saveAppClient(app.key, client);
            await props.onAppSaved();
          }
          return api.startSlackLogin(agent.id);
        },
        (result) => api.finishSlackLogin(agent.id, result),
      );
      await props.onJoined();
    } catch (failure) {
      setError((failure as Error).message);
    }
    setBusy(false);
  }

  if (!app.app_saved && !isAdmin) {
    return <p className="text-sm">{t("common.slack.needsAdmin")}</p>;
  }
  return (
    <div className="max-w-lg space-y-3">
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {form === "app" && (
        <>
          <p className="text-sm">{t("common.slack.once")}</p>
          <OwnAppForm tool={app} busy={busy} onSubmit={(client) => void join(client)} />
        </>
      )}
      {form === "tokens" && (
        <TokenForm agent={agent} link={props.link} onSaved={props.onJoined} />
      )}
      {form === null && (
        <button
          type="button"
          onClick={() => (app.app_saved ? void join() : setForm("app"))}
          className="btn-primary"
        >
          {t(busy ? "common.slack.adding" : "common.slack.add")}
        </button>
      )}
      {app.app_saved && form === null && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-fg-muted">
          {isAdmin && (
            <button type="button" onClick={() => setForm("app")} className="hover:text-fg hover:underline">
              {t("common.slack.newApp")}
            </button>
          )}
          <button type="button" onClick={() => setForm("tokens")} className="hover:text-fg hover:underline">
            {t("common.slack.withKeys")}
          </button>
        </div>
      )}
    </div>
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
