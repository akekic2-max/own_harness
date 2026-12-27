"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, type Agent, type SlackMembership } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Field } from "./onboarding/StepCard";

const CHECK_MS = 3000;

/** Macht den Bot zum Mitglied im Slack-Workspace, sodass man ihn dort mit @ anschreiben kann. */
export function SlackMember({ agent }: { agent: Agent }) {
  const { t } = useT();
  const [slack, setSlack] = useState<SlackMembership | null>(null);
  const [open, setOpen] = useState(false);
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
        ) : open ? (
          <TokenForm agent={agent} link={slack.create_link} onSaved={refresh} />
        ) : (
          <button type="button" onClick={() => setOpen(true)} className="btn-primary">
            {t("common.slack.add")}
          </button>
        )}
      </div>
    </section>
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
