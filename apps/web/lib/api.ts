export type Template = {
  key: string;
  label: string;
  tagline: string;
  color: string;
  suggestions: string[];
};

export type Agent = {
  id: string;
  name: string;
  owner: string;
  template: Template;
};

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

export type ToolField = {
  name: string;
  label: string;
  secret: boolean;
  help?: string;
};

export type CatalogTool = {
  key: string;
  name: string;
  description: string;
  color: string;
  fields: ToolField[];
};

export type Connection = { key: string; name: string };

export type StreamHandlers = {
  onText: (text: string) => void;
  onActivity: (label: string) => void;
};

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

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
  connect: (agentId: string, key: string, values: Record<string, string>) =>
    request<void>(`/api/agents/${agentId}/tools/${key}`, json("PUT", { values })),
  connectCustom: (agentId: string, body: { name: string; url: string; token: string }) =>
    request<Connection>(`/api/agents/${agentId}/tools/custom`, json("POST", body)),
  disconnect: (agentId: string, key: string) =>
    request<void>(`/api/agents/${agentId}/tools/${key}`, { method: "DELETE" }),
};

function json(method: string, body: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

/** Send a message and stream the answer. Resolves when the turn ends; throws on errors. */
export async function streamMessage(
  chatId: string,
  content: string,
  handlers: StreamHandlers,
  signal: AbortSignal,
): Promise<void> {
  const response = await fetch(`${API_URL}/api/chats/${chatId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content }),
    signal,
  });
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
