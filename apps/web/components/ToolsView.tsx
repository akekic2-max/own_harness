"use client";

import { useCallback, useEffect, useState } from "react";
import { api, type Agent, type AppClient, type CatalogTool, type Connection } from "@/lib/api";
import { finishAppLogin } from "@/lib/appLogin";
import { fileUrl } from "@/lib/connection";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { KeyForm } from "./onboarding/KeyForm";
import { OwnAppForm } from "./OwnAppForm";
import { SlackMember } from "./SlackMember";

/**
 * Apps eines Bots verbinden und trennen. Die Liste kommt vom Server aus mcp_catalog.json, hier
 * steht nichts zu einzelnen Apps.
 */
export function ToolsView({ agent }: { agent: Agent }) {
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

  // Meldet sich bei der App an. Das Anmeldefenster und diese Seite reden nicht direkt miteinander,
  // deshalb wartet finishAppLogin auf das Ergebnis.
  // `prepare` läuft davor, aber erst nach dem Öffnen des Fensters, sonst blockiert es der Browser.
  async function connect(target: string, prepare?: () => Promise<void>) {
    setError(null);
    setBusy(target);
    // Open the login window right away so the browser does not block it as a pop-up.
    const popup = window.open("", "app-login", "width=520,height=720");
    try {
      await prepare?.();
      const result = await api.connectUrl(agent.id, target);
      if (result.status === "login" && result.url && result.state && popup) {
        popup.location.href = result.url;
        if (await finishAppLogin(result.state)) setOwnApp(null);
      }
      popup?.close();
      setBusy(null);
      setUrl("");
      await refresh();
    } catch (err) {
      popup?.close();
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
  const catalogKeys = new Set(catalog.map((t) => t.key));
  // Apps, die über ihre Adresse verbunden wurden und nicht im Katalog stehen.
  const custom = connections.filter((c) => !catalogKeys.has(c.key));

  return (
    <div className="mx-auto w-full max-w-4xl animate-fade px-6 py-8">
      <h1 className="text-2xl font-semibold">
        {t("common.tools.title", { name: agent.name })}
      </h1>
      <p className="mt-1 text-fg-muted">{t("common.tools.description")}</p>
      {!agent.owned && (
        <p className="mt-4 text-sm">{t("onboarding.apps.shared", { name: agent.owner })}</p>
      )}
      {agent.owned && <SlackMember key={agent.id} agent={agent} />}
      {agent.owned && <UrlForm url={url} onChange={setUrl} busy={busy === url} onSubmit={() => connect(url.trim())} />}
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
      <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {custom.map((c) => (
          <AppCard
            key={c.key}
            name={c.name}
            description={t("common.tools.customAddress")}
            connected
            allowed={c.allowed}
            onAskAgain={askAgain}
            readOnly={!agent.owned}
          >
            <Button variant="ghost" onClick={() => disconnect(c.key)}>
              {t("common.tools.disconnect")}
            </Button>
          </AppCard>
        ))}
        {catalog.map((tool) => (
          <AppCard
            key={tool.key}
            name={tool.name}
            description={tool.description}
            icon={fileUrl(`/api/tools/${tool.key}/icon`)}
            connected={connected.has(tool.key)}
            allowed={connected.get(tool.key)?.allowed}
            onAskAgain={askAgain}
            readOnly={!agent.owned}
          >
            {connected.has(tool.key) ? (
              <Button variant="ghost" onClick={() => disconnect(tool.key)}>
                {t("common.tools.disconnect")}
              </Button>
            ) : keyApp === tool.key ? (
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
            ) : (
              <>
                <Button onClick={() => start(tool)}>
                  {busy === tool.url ? t("common.tools.connecting") : t("common.tools.connect")}
                </Button>
                {tool.app_saved && isAdmin && (
                  <Button variant="ghost" onClick={() => setOwnApp(tool.key)}>
                    {t("common.tools.ownApp.change")}
                  </Button>
                )}
              </>
            )}
          </AppCard>
        ))}
      </div>
    </div>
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
      className="mt-6 flex gap-2"
    >
      <input
        type="url"
        required
        pattern="https://.*"
        placeholder={t("common.tools.urlPlaceholder")}
        aria-label={t("common.tools.urlAria")}
        value={props.url}
        onChange={(e) => props.onChange(e.target.value)}
        className="focus-field min-w-0 flex-1 rounded-lg border border-stroke bg-field px-3 py-1.5 text-sm"
      />
      <Button type="submit">
        {props.busy ? t("common.tools.connecting") : t("common.tools.connect")}
      </Button>
    </form>
  );
}

/** Eine App mit Zustand, dauerhaften Freigaben und ihren Knöpfen. */
function AppCard(props: {
  name: string;
  description: string;
  icon?: string;
  connected: boolean;
  allowed?: Connection["allowed"];
  onAskAgain: (tool: string) => void;
  /** Apps of a shared bot are managed by its owner. */
  readOnly: boolean;
  children: React.ReactNode;
}) {
  const { t } = useT();
  return (
    <div className="flex flex-col gap-3 rounded-xl surface p-4">
      <div className="flex items-center gap-3">
        <AppIcon name={props.name} src={props.icon} />
        <span className="flex-1 text-sm font-semibold">{props.name}</span>
        {props.connected && (
          <span className="rounded-full bg-success/12 px-2 py-0.5 text-xs font-medium text-success">
            {t("common.tools.connected")}
          </span>
        )}
      </div>
      <p className="flex-1 text-sm text-fg-muted">{props.description}</p>
      {props.allowed && props.allowed.length > 0 && (
        <div className="border-t border-stroke pt-3">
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
                  className="flex max-w-full items-center gap-1.5 rounded-full border border-stroke-strong py-0.5 pr-2 pl-2.5 text-xs hover:bg-hover"
                >
                  <span className="truncate">{item.action}</span>
                  <span aria-hidden className="text-fg-subtle">×</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!props.readOnly && <div>{props.children}</div>}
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
        className="h-9 w-9 shrink-0 rounded-lg border border-stroke bg-white object-contain p-1"
      />
    );
  }
  return (
    <span
      aria-hidden
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-active text-sm font-semibold text-fg-muted"
    >
      {name.charAt(0)}
    </span>
  );
}

/** Knopf auf einer App-Karte. */
function Button(props: {
  children: React.ReactNode;
  onClick?: () => void;
  type?: "button" | "submit";
  variant?: "primary" | "ghost";
}) {
  const style =
    props.variant === "ghost"
      ? "rounded-lg px-3 py-1.5 text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg"
      : "btn-primary";
  return (
    <button
      type={props.type ?? "button"}
      onClick={props.onClick}
      className={`whitespace-nowrap ${style}`}
    >
      {props.children}
    </button>
  );
}
