export type Template = {
  key: string;
  label: string;
  tagline: string;
  color: string;
  suggestions: string[];
};

export type ModelChoice = { provider: string; model: string };

export type Agent = {
  id: string;
  name: string;
  owner: string;
  template: Template;
  model: ModelChoice;
};

export type ProviderModel = { id: string; label: string };

export type Provider = {
  key: string;
  label: string;
  description: string;
  status: "ready" | "login" | "missing";
  hint: string;
  models: ProviderModel[];
};

export type Upload = { path: string; name: string };

export type Chat = {
  id: string;
  agent_id: string;
  title: string;
  created_at: string;
  updated_at: string;
};

export type Message = {
  role: "user" | "assistant";
  content: string;
  error: string | null;
};

export type CatalogTool = {
  key: string;
  name: string;
  description: string;
  domain: string;
  url: string;
};

export type Connection = { key: string; name: string };

export type StreamHandlers = {
  onText: (text: string) => void;
  onActivity: (label: string) => void;
};

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, init);
  if (!response.ok) {
    throw new Error(await errorText(response));
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

async function errorText(response: Response): Promise<string> {
  try {
    const body: { detail?: string } = await response.json();
    return body.detail ?? `Fehler ${response.status}`;
  } catch {
    return `Fehler ${response.status}`;
  }
}

export const api = {
  agents: () => request<Agent[]>("/api/agents"),
  chats: (agentId: string) => request<Chat[]>(`/api/agents/${agentId}/chats`),
  createChat: (agentId: string) =>
    request<Chat>(`/api/agents/${agentId}/chats`, { method: "POST" }),
  deleteChat: (chatId: string) =>
    request<void>(`/api/chats/${chatId}`, { method: "DELETE" }),
  messages: (chatId: string) => request<Message[]>(`/api/chats/${chatId}/messages`),
  catalog: () => request<CatalogTool[]>("/api/tools"),
  connections: (agentId: string) => request<Connection[]>(`/api/agents/${agentId}/tools`),
  connectUrl: (agentId: string, url: string) =>
    request<{ status: "login" | "connected"; url?: string; key?: string }>(
      `/api/agents/${agentId}/tools/url`,
      json("POST", { url }),
    ),
  disconnect: (agentId: string, key: string) =>
    request<void>(`/api/agents/${agentId}/tools/${key}`, { method: "DELETE" }),
  providers: (refresh = false) =>
    request<Provider[]>(`/api/providers${refresh ? "?refresh=true" : ""}`),
  setModel: (agentId: string, choice: ModelChoice) =>
    request<ModelChoice>(`/api/agents/${agentId}/model`, json("PUT", choice)),
  renameChat: (chatId: string, title: string) =>
    request<Chat>(`/api/chats/${chatId}`, json("PATCH", { title })),
  deleteAllChats: (agentId: string) =>
    request<void>(`/api/agents/${agentId}/chats`, { method: "DELETE" }),
  resetMemory: (agentId: string) =>
    request<void>(`/api/agents/${agentId}/memory/reset`, { method: "POST" }),
  upload: async (chatId: string, file: File) =>
    request<Upload>(`/api/chats/${chatId}/files`, json("POST", {
      name: file.name,
      data: await toBase64(file),
    })),
};

async function toBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function json(method: string, body: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

/** What a turn sends: a new message (with uploaded file paths) or a request to redo the last answer. */
export type TurnInput = { content: string; files: string[] } | { regenerate: true };

/** Send a message and stream the answer. Resolves when the turn ends; throws on errors. */
export async function streamMessage(
  chatId: string,
  input: TurnInput,
  handlers: StreamHandlers,
  signal: AbortSignal,
): Promise<void> {
  const regenerate = "regenerate" in input;
  const response = await fetch(
    `${API_URL}/api/chats/${chatId}/${regenerate ? "regenerate" : "messages"}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: regenerate ? undefined : JSON.stringify(input),
      signal,
    },
  );
  if (!response.ok || !response.body) {
    throw new Error(await errorText(response));
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += value;
    const blocks = buffer.split("\n\n");
    buffer = blocks.pop() ?? "";
    for (const block of blocks) {
      if (handleEvent(block, handlers)) return;
    }
  }
}

/** Apply one SSE block; returns true when the turn is over. */
function handleEvent(block: string, handlers: StreamHandlers): boolean {
  const event = /^event: (.*)$/m.exec(block)?.[1];
  const data = /^data: (.*)$/m.exec(block)?.[1];
  if (!event || data === undefined) return false;
  const { text } = JSON.parse(data) as { text: string };
  if (event === "text") handlers.onText(text);
  if (event === "activity") handlers.onActivity(text);
  if (event === "error") throw new Error(text);
  return event === "done";
}
