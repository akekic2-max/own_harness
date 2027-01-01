"use client";

import { useCallback, useEffect, useState } from "react";
import { api, type Agent, type CatalogTool, type SlackMembership } from "@/lib/api";
import { fileUrl } from "@/lib/connection";
import { useT } from "@/lib/i18n";
import { JoinSlack } from "./JoinSlack";
import { AppIcon } from "./ToolsView";
import { listRow } from "./ui";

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
    <section>
      <div className={`flex-wrap ${listRow}`}>
        <AppIcon name={props.app.name} src={fileUrl(`/api/tools/${props.app.key}/icon`)} />
        <div className="min-w-0 flex-1 basis-60">
          <h3 className="text-row font-semibold">{t("common.slack.title", { name: agent.name })}</h3>
          <p className="text-fg-muted">
            {slack.member && !slack.code
              ? t("common.slack.ready", { name: agent.name })
              : t("common.slack.text")}
          </p>
        </div>
        {slack.member ? (
          <button type="button" onClick={() => void remove()} className="btn-secondary">
            {t("common.slack.remove")}
          </button>
        ) : (
          <JoinSlack {...props} link={slack.create_link} onJoined={refresh} />
        )}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
      {slack.member && !slack.online && (
        <p className="mt-2 text-sm text-warning">{t("common.slack.offline")}</p>
      )}
      {slack.code && (
        <div className="mt-3">
          <p>{t("common.slack.sendCode", { name: agent.name })}</p>
          <code className="mt-2 inline-block rounded-lg bg-active px-3 py-1.5 font-semibold select-all">
            {slack.code}
          </code>
        </div>
      )}
    </section>
  );
}
