"use client";

import { useCallback, useEffect, useState } from "react";
import { api, type Agent, type AppClient, type CatalogTool, type Connection } from "@/lib/api";
import { signIn } from "@/lib/appLogin";
import { fileUrl } from "@/lib/connection";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { Avatar } from "./Avatar";
import { KeyForm } from "./onboarding/KeyForm";
import { OwnAppForm } from "./OwnAppForm";
import { PageTitle } from "./PageTitle";
import { SlackMember } from "./SlackMember";
import { formField, iconBox, listHeading, listRow, twoColumns } from "./ui";

/**
 * Apps eines Bots verbinden und trennen. Die Liste kommt vom Server aus mcp_catalog.json, hier
 * steht nichts zu einzelnen Apps. Nur Slack hat darunter einen eigenen Abschnitt, weil ein Bot dort auch
 * Mitglied werden kann.
 */
export function ToolsView({
  agent,
  agents = [],
  onSelectAgent,
}: {
  agent: Agent;
  /** Zur Wahl oben, denn jeder Bot hat seine eigenen Apps. Fehlt beides, gibt es keine Auswahl, etwa bei der Einrichtung des ersten Bots. */
  agents?: Agent[];
  onSelectAgent?: (id: string) => void;
}) {
  const { t, language } = useT();
  const { is_admin: isAdmin } = useMe();
  const [catalog, setCatalog] = useState<CatalogTool[]>([]);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The app whose key is being entered. */
  const [keyApp, setKeyApp] = useState<string | null>(null);
  /** The app whose own client at the service is being entered. */
  const [ownApp, setOwnApp] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setConnections(await api.connections(agent.id));
  }, [agent.id, language]);

  const loadCatalog = useCallback(
    () => api.catalog().then(setCatalog).catch(() => setCatalog([])),
    [language],
  );
  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);
  useEffect(() => {
    refresh().catch(() => setConnections([]));
  }, [refresh]);

  // Meldet sich bei der App an. `prepare` läuft davor.
  async function connect(target: string, prepare?: () => Promise<void>) {
    setError(null);
    setBusy(target);
    try {
      const signedIn = await signIn(async () => {
        await prepare?.();
        return api.connectUrl(agent.id, target);
      });
      if (signedIn) setOwnApp(null);
      setBusy(null);
      setUrl("");
      await refresh();
    } catch (err) {
      setBusy(null);
      setError((err as Error).message);
    }
  }

  async function connectWithKey(app: string, key: string) {
    await api.connectWithKey(agent.id, app, key);
    setKeyApp(null);
    await refresh();
  }

  // Speichert die eigene App des Teams und meldet sich gleich damit an.
  async function connectOwnApp(tool: CatalogTool, client: AppClient) {
    await connect(tool.url, async () => {
      await api.saveAppClient(tool.key, client);
      await loadCatalog();
    });
  }

  async function disconnect(key: string) {
    await api.disconnect(agent.id, key);
    await refresh();
  }

  // Nimmt ein „Immer erlauben“ zurück.
  async function askAgain(tool: string) {
    await api.disallowTool(agent.id, tool);
    await refresh();
  }

  // Je nach App kommt zuerst ein Formular oder gleich die Anmeldung.
  function start(tool: CatalogTool) {
    if (tool.key_page) setKeyApp(tool.key);
    else if (tool.app_page && !tool.app_saved && isAdmin) setOwnApp(tool.key);
    else void connect(tool.url);
  }

  const connected = new Map(connections.map((c) => [c.key, c]));
  const slackApp = catalog.find((tool) => tool.key === "slack");
  const catalogKeys = new Set(catalog.map((t) => t.key));
  // Apps, die über ihre Adresse verbunden wurden und nicht im Katalog stehen.
  const custom = connections.filter((c) => !catalogKeys.has(c.key));

  const isConnected = (tool: CatalogTool) => connected.has(tool.key);
  const more = catalog.filter((tool) => !isConnected(tool));
  const card = (tool: CatalogTool) => (
    <AppCard
      key={tool.key}
      name={tool.name}
      description={tool.description}
      icon={fileUrl(`/api/tools/${tool.key}/icon`)}
      allowed={connected.get(tool.key)?.allowed}
      onAskAgain={askAgain}
      readOnly={!agent.owned}
      form={
        keyApp === tool.key ? (
          <KeyForm
            name={tool.name}
            keyPage={tool.key_page}
            onSave={(key) => connectWithKey(tool.key, key)}
          />
        ) : ownApp === tool.key ? (
          <OwnAppForm
            tool={tool}
            busy={busy === tool.url}
            onSubmit={(client) => void connectOwnApp(tool, client)}
          />
        ) : undefined
      }
    >
      {isConnected(tool) ? (
        <Button onClick={() => disconnect(tool.key)}>{t("common.tools.disconnect")}</Button>
      ) : (
        <>
          {tool.app_saved && isAdmin && (
            <Button quiet onClick={() => setOwnApp(tool.key)}>
              {t("common.tools.ownApp.change")}
            </Button>
          )}
          <Button onClick={() => start(tool)}>
            {busy === tool.url ? t("common.tools.connecting") : t("common.tools.connect")}
          </Button>
        </>
      )}
    </AppCard>
  );

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[80rem] animate-fade flex-col px-5 pt-4 pb-16 md:px-11 md:pt-8 md:pb-5.5">
      <PageTitle title={t("common.sidebar.apps")} />
      {agents.length > 1 && (
        <ul className="-ml-2 mb-5 flex gap-2 overflow-x-auto [scrollbar-width:none]">
          {agents.map((bot) => (
            <li key={bot.id} className="shrink-0">
              <button
                type="button"
                onClick={() => onSelectAgent?.(bot.id)}
                aria-current={bot.id === agent.id ? "page" : undefined}
                className="flex w-26 flex-col items-center gap-1 rounded-2xl px-1.5 pt-2.5 pb-2 font-semibold hover:bg-hover aria-[current=page]:bg-card"
              >
                <Avatar agent={bot} size={56} />
                <span className="max-w-full truncate">{bot.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {!agent.owned && (
        <p className="mb-4 text-fg-muted">{t("onboarding.apps.shared", { name: agent.owner })}</p>
      )}
      {error && (
        <p role="alert" className="mb-4 text-sm text-danger">
          {error}
        </p>
      )}
      {connections.length > 0 && (
        <AppList title={t("common.tools.connected", { name: agent.name })}>
          {custom.map((c) => (
            <AppCard
              key={c.key}
              name={c.name}
              description={t("common.tools.customAddress")}
              allowed={c.allowed}
              onAskAgain={askAgain}
              readOnly={!agent.owned}
            >
              <Button onClick={() => disconnect(c.key)}>{t("common.tools.disconnect")}</Button>
            </AppCard>
          ))}
          {catalog.filter(isConnected).map(card)}
        </AppList>
      )}
      {more.length > 0 && <AppList title={t("common.tools.more")}>{more.map(card)}</AppList>}
      {agent.owned && slackApp && (
        <SlackMember key={agent.id} agent={agent} app={slackApp} onAppSaved={loadCatalog} />
      )}
      {agent.owned && (
        <UrlForm
          url={url}
          onChange={setUrl}
          busy={busy === url}
          onSubmit={() => connect(url.trim())}
        />
      )}
    </div>
  );
}

/** Apps mit gemeinsamer Überschrift, in breiten Fenstern zu zweit nebeneinander. */
function AppList({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="first-of-type:[&>h2]:mt-0">
      <h2 className={listHeading}>{title}</h2>
      <div className={`items-start ${twoColumns}`}>{children}</div>
    </section>
  );
}

/** Verbindet eine App über ihre MCP-Adresse, auch wenn sie nicht im Katalog steht. */
function UrlForm(props: {
  url: string;
  busy: boolean;
  onChange: (value: string) => void;
  onSubmit: () => void;
}) {
  const { t } = useT();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        props.onSubmit();
      }}
      className="mt-auto flex items-center gap-2.5 pt-6"
    >
      <input
        type="url"
        required
        pattern="https://.*"
        placeholder={t("common.tools.urlPlaceholder")}
        aria-label={t("common.tools.urlAria")}
        value={props.url}
        onChange={(e) => props.onChange(e.target.value)}
        className={`h-12 min-w-0 flex-1 rounded-full! ${formField}`}
      />
      <button type="submit" className="btn-secondary btn-large">
        {props.busy ? t("common.tools.connecting") : t("common.tools.connect")}
      </button>
    </form>
  );
}

/** Eine App mit dauerhaften Freigaben und ihren Knöpfen. */
function AppCard(props: {
  name: string;
  description: string;
  icon?: string;
  allowed?: Connection["allowed"];
  onAskAgain: (tool: string) => void;
  /** Apps of a shared bot are managed by its owner. */
  readOnly: boolean;
  /** Was man zum Verbinden eintragen muss. Es braucht die ganze Breite. */
  form?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { t } = useT();
  return (
    <div role="group" aria-label={props.name} className="min-w-0">
      <div className={listRow}>
        <AppIcon name={props.name} src={props.icon} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-row font-semibold">{props.name}</h3>
          <p className="truncate text-fg-muted" title={props.description}>
            {props.description}
          </p>
        </div>
        {!props.readOnly && !props.form && (
          <div className="flex shrink-0 items-center">{props.children}</div>
        )}
      </div>
      {!props.readOnly && props.form && <div className="mt-1 mb-4">{props.form}</div>}
      {props.allowed && props.allowed.length > 0 && (
        <div className="mb-3 pl-15.5">
          <p className="text-xs font-medium text-fg-muted">{t("common.tools.allowed")}</p>
          <ul className="mt-1.5 flex flex-wrap gap-1.5">
            {props.allowed.map((item) => (
              <li key={item.tool} className="max-w-full">
                <button
                  type="button"
                  disabled={props.readOnly}
                  onClick={() => props.onAskAgain(item.tool)}
                  aria-label={t("common.tools.askAgain", { action: item.action })}
                  title={t("common.tools.askAgain", { action: item.action })}
                  className="flex max-w-full items-center gap-1.5 rounded-full bg-card py-1 pr-2.5 pl-3 text-xs hover:bg-active"
                >
                  <span className="truncate">{item.action}</span>
                  <span aria-hidden className="text-fg-subtle">×</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Das Logo der App im grauen Feld. Lässt es sich nicht laden, steht der Anfangsbuchstabe da. */
export function AppIcon({ name, src }: { name: string; src?: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span aria-hidden className={iconBox}>
      {src && !failed ? (
        // Viele Logos sind dunkel und durchsichtig. Im dunklen Design brauchen sie einen hellen Grund.
        <img
          src={src}
          alt=""
          onError={() => setFailed(true)}
          className="h-6.5 w-6.5 rounded-md object-contain dark:bg-white dark:p-0.5"
        />
      ) : (
        name.charAt(0)
      )}
    </span>
  );
}

/** Knopf in der Zeile einer App. */
function Button(props: {
  children: React.ReactNode;
  onClick: () => void;
  quiet?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      className={`whitespace-nowrap ${props.quiet ? "btn-quiet" : "btn-secondary"}`}
    >
      {props.children}
    </button>
  );
}
