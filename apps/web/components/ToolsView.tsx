"use client";

import { useCallback, useEffect, useState } from "react";
import { api, type Agent, type CatalogTool, type Connection } from "@/lib/api";

export function ToolsView({ agent }: { agent: Agent }) {
  const [catalog, setCatalog] = useState<CatalogTool[]>([]);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [open, setOpen] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setConnections(await api.connections(agent.id));
  }, [agent.id]);

  useEffect(() => {
    api.catalog().then(setCatalog).catch(() => setCatalog([]));
  }, []);
  useEffect(() => {
    setOpen(null);
    refresh().catch(() => setConnections([]));
  }, [refresh]);

  const connected = new Set(connections.map((c) => c.key));
  const custom = connections.filter((c) => c.key.startsWith("custom_"));

  async function disconnect(key: string) {
    await api.disconnect(agent.id, key);
    await refresh();
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-8">
      <h1 className="text-2xl font-semibold tracking-tight">Tools für {agent.name}</h1>
      <p className="mt-1 text-neutral-500">
        Verbinde Tools, die nur dieser Agent benutzen darf. Zugangsdaten bleiben auf diesem Rechner.
      </p>
      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {catalog.map((tool) => (
          <ToolCard
            key={tool.key}
            tool={tool}
            connected={connected.has(tool.key)}
            open={open === tool.key}
            onOpen={() => setOpen(open === tool.key ? null : tool.key)}
            onConnect={async (values) => {
              await api.connect(agent.id, tool.key, values);
              setOpen(null);
              await refresh();
            }}
            onDisconnect={() => disconnect(tool.key)}
          />
        ))}
        {custom.map((c) => (
          <CustomConnectedCard key={c.key} connection={c} onDisconnect={() => disconnect(c.key)} />
        ))}
        <CustomToolCard
          open={open === "custom"}
          onOpen={() => setOpen(open === "custom" ? null : "custom")}
          onConnect={async (body) => {
            await api.connectCustom(agent.id, body);
            setOpen(null);
            await refresh();
          }}
        />
      </div>
    </div>
  );
}

const card =
  "flex flex-col gap-3 rounded-xl border border-neutral-200 p-4 dark:border-neutral-800";

function ToolHeader({ name, color, connected }: { name: string; color: string; connected: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <span
        aria-hidden
        className="flex h-9 w-9 items-center justify-center rounded-lg text-sm font-semibold text-white"
        style={{ backgroundColor: color }}
      >
        {name.charAt(0)}
      </span>
      <span className="flex-1 font-medium">{name}</span>
      {connected && (
        <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs text-green-800 dark:bg-green-950 dark:text-green-300">
          Verbunden
        </span>
      )}
    </div>
  );
}

type ToolCardProps = {
  tool: CatalogTool;
  connected: boolean;
  open: boolean;
  onOpen: () => void;
  onConnect: (values: Record<string, string>) => Promise<void>;
  onDisconnect: () => void;
};

function ToolCard({ tool, connected, open, onOpen, onConnect, onDisconnect }: ToolCardProps) {
  return (
    <div className={card}>
      <ToolHeader name={tool.name} color={tool.color} connected={connected} />
      <p className="flex-1 text-sm text-neutral-600 dark:text-neutral-400">{tool.description}</p>
      {open ? (
        <ConnectForm
          fields={tool.fields.map((f) => ({ ...f, required: true }))}
          submitLabel={connected ? "Speichern" : "Verbinden"}
          onSubmit={onConnect}
          onCancel={onOpen}
        />
      ) : (
        <div className="flex gap-2">
          <Button onClick={onOpen}>{connected ? "Zugang ändern" : "Verbinden"}</Button>
          {connected && (
            <Button variant="ghost" onClick={onDisconnect}>
              Trennen
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function CustomConnectedCard(props: { connection: Connection; onDisconnect: () => void }) {
  return (
    <div className={card}>
      <ToolHeader name={props.connection.name} color="#525252" connected />
      <p className="flex-1 text-sm text-neutral-600 dark:text-neutral-400">Eigener MCP-Server</p>
      <div>
        <Button variant="ghost" onClick={props.onDisconnect}>
          Trennen
        </Button>
      </div>
    </div>
  );
}

type CustomBody = { name: string; url: string; token: string };

function CustomToolCard(props: {
  open: boolean;
  onOpen: () => void;
  onConnect: (body: CustomBody) => Promise<void>;
}) {
  const fields: FormField[] = [
    { name: "name", label: "Name", secret: false, required: true },
    { name: "url", label: "Adresse des MCP-Servers (https://…)", secret: false, required: true },
    { name: "token", label: "Token (optional)", secret: true, required: false },
  ];
  return (
    <div className={`${card} border-dashed`}>
      <ToolHeader name="Eigenes Tool" color="#a3a3a3" connected={false} />
      <p className="flex-1 text-sm text-neutral-600 dark:text-neutral-400">
        Einen beliebigen MCP-Server per Adresse anbinden.
      </p>
      {props.open ? (
        <ConnectForm
          fields={fields}
          submitLabel="Hinzufügen"
          onSubmit={(v) => props.onConnect({ name: v.name, url: v.url, token: v.token ?? "" })}
          onCancel={props.onOpen}
        />
      ) : (
        <div>
          <Button onClick={props.onOpen}>Hinzufügen</Button>
        </div>
      )}
    </div>
  );
}

type FormField = { name: string; label: string; secret: boolean; required: boolean; help?: string };

function ConnectForm(props: {
  fields: FormField[];
  submitLabel: string;
  onSubmit: (values: Record<string, string>) => Promise<void>;
  onCancel: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await props.onSubmit(values);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      {props.fields.map((field) => (
        <label key={field.name} className="text-sm">
          <span className="mb-1 block text-neutral-600 dark:text-neutral-400">{field.label}</span>
          <input
            type={field.secret ? "password" : "text"}
            required={field.required}
            autoComplete="off"
            value={values[field.name] ?? ""}
            onChange={(e) => setValues({ ...values, [field.name]: e.target.value })}
            className="w-full rounded-lg border border-neutral-300 bg-transparent px-3 py-1.5 outline-none focus:border-neutral-500 dark:border-neutral-700"
          />
          {field.help && <span className="mt-1 block text-xs text-neutral-500">{field.help}</span>}
        </label>
      ))}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit">{props.submitLabel}</Button>
        <Button variant="ghost" onClick={props.onCancel}>
          Abbrechen
        </Button>
      </div>
    </form>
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
      className={`rounded-lg px-3 py-1.5 text-sm font-medium ${style}`}
    >
      {props.children}
    </button>
  );
}
