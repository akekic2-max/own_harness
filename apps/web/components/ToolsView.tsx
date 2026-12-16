"use client";

import { useCallback, useEffect, useState } from "react";
import { API_URL, api, type Agent, type CatalogTool, type Connection } from "@/lib/api";

export function ToolsView({ agent }: { agent: Agent }) {
  const [catalog, setCatalog] = useState<CatalogTool[]>([]);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setConnections(await api.connections(agent.id));
  }, [agent.id]);

  useEffect(() => {
    api.catalog().then(setCatalog).catch(() => setCatalog([]));
  }, []);
  useEffect(() => {
    refresh().catch(() => setConnections([]));
  }, [refresh]);
  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.origin !== new URL(API_URL).origin) return;
      if (event.data?.type === "app-connected") {
        setBusy(null);
        void refresh();
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [refresh]);

  async function connect(target: string) {
    setError(null);
    setBusy(target);
    // Open the login window right away so the browser does not block it as a pop-up.
    const popup = window.open("", "app-login", "width=520,height=720");
    try {
      const result = await api.connectUrl(agent.id, target);
      if (result.status === "login" && result.url && popup) {
        popup.location.href = result.url;
        return;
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

  async function disconnect(key: string) {
    await api.disconnect(agent.id, key);
    await refresh();
  }

  const connected = new Map(connections.map((c) => [c.key, c]));
  const catalogKeys = new Set(catalog.map((t) => t.key));
  const custom = connections.filter((c) => !catalogKeys.has(c.key));

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-8">
      <h1 className="text-2xl font-semibold tracking-tight">Apps für {agent.name}</h1>
      <p className="mt-1 text-neutral-500">
        Apps werden per MCP angebunden und gelten nur für diesen Agent. Nach dem Verbinden meldest
        du dich direkt bei der App an.
      </p>
      <UrlForm url={url} onChange={setUrl} busy={busy === url} onSubmit={() => connect(url.trim())} />
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {custom.map((c) => (
          <AppCard key={c.key} name={c.name} description="Eigene MCP-Adresse" connected>
            <Button variant="ghost" onClick={() => disconnect(c.key)}>
              Trennen
            </Button>
          </AppCard>
        ))}
        {catalog.map((tool) => (
          <AppCard
            key={tool.key}
            name={tool.name}
            description={tool.description}
            icon={`${API_URL}/api/tools/${tool.key}/icon`}
            connected={connected.has(tool.key)}
          >
            {connected.has(tool.key) ? (
              <Button variant="ghost" onClick={() => disconnect(tool.key)}>
                Trennen
              </Button>
            ) : (
              <Button onClick={() => connect(tool.url)}>
                {busy === tool.url ? "Anmeldung läuft …" : "Verbinden"}
              </Button>
            )}
          </AppCard>
        ))}
      </div>
    </div>
  );
}

function UrlForm(props: {
  url: string;
  busy: boolean;
  onChange: (value: string) => void;
  onSubmit: () => void;
}) {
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
        placeholder="MCP-Adresse, z. B. https://mcp.notion.com/mcp"
        aria-label="MCP-Adresse der App"
        value={props.url}
        onChange={(e) => props.onChange(e.target.value)}
        className="min-w-0 flex-1 rounded-xl border border-neutral-300 bg-transparent px-4 py-2 outline-none focus:border-neutral-500 dark:border-neutral-700"
      />
      <Button type="submit">{props.busy ? "Anmeldung läuft …" : "Verbinden"}</Button>
    </form>
  );
}

function AppCard(props: {
  name: string;
  description: string;
  icon?: string;
  connected: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
      <div className="flex items-center gap-3">
        <AppIcon name={props.name} src={props.icon} />
        <span className="flex-1 font-medium">{props.name}</span>
        {props.connected && (
          <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs text-green-800 dark:bg-green-950 dark:text-green-300">
            Verbunden
          </span>
        )}
      </div>
      <p className="flex-1 text-sm text-neutral-600 dark:text-neutral-400">{props.description}</p>
      <div>{props.children}</div>
    </div>
  );
}

function AppIcon({ name, src }: { name: string; src?: string }) {
  const [failed, setFailed] = useState(false);
  if (src && !failed) {
    return (
      <img
        src={src}
        alt=""
        onError={() => setFailed(true)}
        className="h-9 w-9 rounded-lg border border-neutral-200 bg-white object-contain p-1 dark:border-neutral-700"
      />
    );
  }
  return (
    <span
      aria-hidden
      className="flex h-9 w-9 items-center justify-center rounded-lg bg-neutral-500 text-sm font-semibold text-white"
    >
      {name.charAt(0)}
    </span>
  );
}

function Button(props: {
  children: React.ReactNode;
  onClick?: () => void;
  type?: "button" | "submit";
  variant?: "primary" | "ghost";
}) {
  const style =
    props.variant === "ghost"
      ? "text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
      : "bg-neutral-900 text-white hover:bg-neutral-700 dark:bg-white dark:text-neutral-900";
  return (
    <button
      type={props.type ?? "button"}
      onClick={props.onClick}
      className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium ${style}`}
    >
      {props.children}
    </button>
  );
}
