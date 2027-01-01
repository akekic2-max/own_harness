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
import { SlackMember } from "./SlackMember";

/**
 * Apps eines Bots verbinden und trennen. Die Liste kommt vom Server aus mcp_catalog.json, hier
 * steht nichts zu einzelnen Apps. Nur Slack hat oben einen eigenen Kasten, weil ein Bot dort auch
 * Mitglied werden kann.
 */
export function ToolsView({
  agent,
  agents = [],
  onSelectAgent,
}: {
  agent: Agent;
  /** Zur Wahl oben, denn jeder Bot hat seine eigenen Apps. */
  /** Fehlt beides, gibt es keine Auswahl, etwa bei der Einrichtung des ersten Bots. */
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
    <div className="mx-auto w-full max-w-[64rem] animate-fade px-5 py-8 sm:px-11">
      <h1 className="text-3xl leading-tight font-bold">
        {t("common.tools.title", { name: agent.name })}
      </h1>
      <p className="mt-2 max-w-[42rem] text-fg-muted">{t("common.tools.description")}</p>
      {agents.length > 1 && (
        <ul className="-mx-3 mt-5 flex flex-wrap gap-1">
          {agents.map((bot) => (
            <li key={bot.id}>
              <button
                type="button"
                onClick={() => onSelectAgent?.(bot.id)}
                aria-current={bot.id === agent.id ? "page" : undefined}
                className="flex w-34 flex-col items-center gap-1.5 rounded-xl px-2 py-2.5 text-sm font-medium text-fg-muted hover:bg-hover aria-[current=page]:bg-card aria-[current=page]:text-fg"
              >
                <Avatar agent={bot} size="list" />
                <span className="max-w-full truncate">{bot.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {!agent.owned && (
        <p className="mt-4 text-sm">{t("onboarding.apps.shared", { name: agent.owner })}</p>
      )}
      {error && (
        <p role="alert" className="mt-4 text-sm text-danger">
          {error}
        </p>
      )}
      {connections.length > 0 && (
        <AppList title={t("common.tools.connected")}>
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
    <section className="mt-8">
      <h2 className="mb-2 text-xl font-semibold">{title}</h2>
      <div className="grid items-start gap-x-10 gap-y-1 xl:grid-cols-2">{children}</div>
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
      className="mt-8 flex gap-2"
    >
      <input
        type="url"
        required
        pattern="https://.*"
        placeholder={t("common.tools.urlPlaceholder")}
        aria-label={t("common.tools.urlAria")}
        value={props.url}
        onChange={(e) => props.onChange(e.target.value)}
        className="focus-field h-11 min-w-0 flex-1 rounded-full border border-transparent bg-field px-5"
      />
      <Button type="submit">
        {props.busy ? t("common.tools.connecting") : t("common.tools.connect")}
      </Button>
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
    <div role="group" aria-label={props.name} className="py-2.5">
      <div className="flex items-center gap-3.5">
        <AppIcon name={props.name} src={props.icon} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold">{props.name}</h3>
          <p className="line-clamp-2 text-sm text-fg-muted" title={props.description}>
            {props.description}
          </p>
        </div>
        {!props.readOnly && !props.form && (
          <div className="flex shrink-0 items-center">{props.children}</div>
        )}
      </div>
      {!props.readOnly && props.form && <div className="mt-3">{props.form}</div>}
      {props.allowed && props.allowed.length > 0 && (
        <div className="mt-2 pl-15">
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

/** Das Logo der App. Lässt es sich nicht laden, steht der Anfangsbuchstabe da. */
export function AppIcon({ name, src }: { name: string; src?: string }) {
  const [failed, setFailed] = useState(false);
  if (src && !failed) {
    return (
      <img
        src={src}
        alt=""
        onError={() => setFailed(true)}
        className="h-11 w-11 shrink-0 rounded-xl bg-white object-contain p-1.5 ring-1 ring-stroke"
      />
    );
  }
  return (
    <span
      aria-hidden
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-active text-base font-semibold text-fg-muted"
    >
      {name.charAt(0)}
    </span>
  );
}

/** Knopf in der Zeile einer App. */
function Button(props: {
  children: React.ReactNode;
  onClick?: () => void;
  type?: "button" | "submit";
  quiet?: boolean;
}) {
  return (
    <button
      type={props.type ?? "button"}
      onClick={props.onClick}
      className={`whitespace-nowrap ${props.quiet ? "btn-quiet" : "btn-secondary"}`}
    >
      {props.children}
    </button>
  );
}
