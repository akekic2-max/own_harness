export type Template = {
  key: string;
  label: string;
  tagline: string;
  color: string;
  suggestions: string[];
};

export type Skill = { name: string; description: string; content: string };

export type ModelChoice = { provider: string; model: string; effort?: string | null };

export type Agent = {
  id: string;
  name: string;
  avatar_url: string | null;
  owner: string;
  custom: boolean;
  template: Template;
  model: ModelChoice;
};

export type BuilderAnswer = { question: string; answer: string };

export type GoalDraft = {
  title: string;
  desired_outcome: string;
  next_step: string;
};

export type GoalStatus = "active" | "paused" | "completed" | "abandoned";

export type Goal = {
  slug: string;
  title: string;
  status: GoalStatus;
  created: string;
  updated: string;
  desired_outcome: string;
  current_state: string;
  next_step: string;
};

export type GoalPayload = {
  title: string;
  desired_outcome: string;
  next_step: string;
  current_state?: string;
};

export type GoalPatch = Partial<{
  title: string;
  status: GoalStatus;
  desired_outcome: string;
  current_state: string;
  next_step: string;
}>;

export type Routine = {
  id: string;
  agent_id: string;
  name: string;
  kind: "dreaming" | "custom";
  prompt: string;
  time: string;
  enabled: boolean;
  chat_id: string | null;
  last_run_at: string | null;
  last_status: RoutineStatus | null;
  last_message: string | null;
  running: boolean;
};

export type RoutineStatus = "ok" | "error" | "skipped";

export type RoutinePayload = {
  name: string;
  prompt: string;
  time: string;
  enabled?: boolean;
};

export type RoutinePatch = Partial<{
  name: string;
  prompt: string;
  time: string;
  enabled: boolean;
}>;

export type AgentDraft = {
  name: string;
  tagline: string;
  color: string;
  suggestions: string[];
  instructions: string;
  goals: GoalDraft[];
};

export type NewAgentPayload = {
  name: string;
  tagline: string;
  color: string;
  suggestions: string[];
  instructions: string;
  goals: GoalDraft[];
  model?: ModelChoice;
};

export type LibraryItem = {
  path: string;
  name: string;
  size: number;
  modified: string;
  source: "upload" | "agent";
  kind: "image" | "document" | "media" | "other";
};

export type ProviderModel = {
  id: string;
  label: string;
  efforts: string[];
  default_effort: string | null;
};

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

export type MediaItem = {
  path: string;
  kind: "image" | "video";
  name: string;
};

export type Message = {
  role: "user" | "assistant";
  content: string;
  error: string | null;
  media?: MediaItem[] | null;
};

export type CatalogTool = {
  key: string;
  name: string;
  description: string;
  domain: string;
  url: string;
};

export type Connection = { key: string; name: string };

export type KnowledgeDocument = {
  id: string;
  name: string;
  original: string;
  text: string;
  size: number;
  pages: number | null;
  uploaded_at: string;
  uploaded_by: string | null;
};

export type KnowledgeOverviewRules = {
  items: string[];
  count: number;
  updated_at: string | null;
};

export type KnowledgeOverviewDocuments = {
  count: number;
  total_size: number;
  total_pages: number;
  by_type: Record<"pdf" | "docx" | "txt" | "md", number>;
  latest: KnowledgeDocument[];
};

export type KnowledgeOverviewMemory = {
  owner: string;
  entries: number;
  updated_at: string;
};

export type KnowledgeOverviewAgent = {
  id: string;
  name: string;
  color: string;
};

export type BrandColor = {
  hex: string;
  name: string | null;
  role: string | null;
  rgb: string | null;
  cmyk: string | null;
  sources: string[];
};

export type BrandFont = {
  family: string;
  role: string | null;
  weights: string[];
  sources: string[];
};

export type BrandToneExample = {
  bad: string;
  good: string;
};

export type BrandTone = {
  summary: string;
  traits: string[];
  do: string[];
  dont: string[];
  examples: BrandToneExample[];
};

export type BrandProfile = {
  colors: BrandColor[];
  fonts: BrandFont[];
  tone: BrandTone | null;
  brand_name: string | null;
  description: string | null;
  brief: string | null;
  audience: string | null;
  positioning: string | null;
  notes: string;
  updated_at: string | null;
  generated_by: "ki" | "automatisch" | null;
};

export type KnowledgeOverviewBrand = {
  color_count: number;
  font_count: number;
  updated_at: string | null;
};

export type KnowledgeOverview = {
  rules: KnowledgeOverviewRules;
  documents: KnowledgeOverviewDocuments;
  brand: KnowledgeOverviewBrand;
  memories: KnowledgeOverviewMemory[];
  agents: KnowledgeOverviewAgent[];
};

export type StreamHandlers = {
  onText: (text: string) => void;
  onActivity: (label: string) => void;
  onMedia?: (item: MediaItem) => void;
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
  agentQuestions: (description: string) =>
    request<{ questions: string[] }>(
      "/api/agents/builder/questions",
      json("POST", { description }),
    ),
  draftAgent: (description: string, answers: BuilderAnswer[]) =>
    request<AgentDraft>(
      "/api/agents/builder/draft",
      json("POST", { description, answers }),
    ),
  createAgent: (agent: NewAgentPayload) =>
    request<Agent>("/api/agents", json("POST", agent)),
  deleteAgent: (agentId: string) =>
    request<void>(`/api/agents/${agentId}`, { method: "DELETE" }),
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
  updateAgent: (agentId: string, patch: { name: string }) =>
    request<Agent>(`/api/agents/${agentId}`, json("PATCH", patch)),
  uploadAvatar: async (agentId: string, file: File) =>
    request<Agent>(
      `/api/agents/${agentId}/avatar`,
      json("POST", { name: file.name, data: await toBase64(file) }),
    ),
  deleteAvatar: (agentId: string) =>
    request<void>(`/api/agents/${agentId}/avatar`, { method: "DELETE" }),
  skills: (agentId: string) => request<Skill[]>(`/api/agents/${agentId}/skills`),
  instructions: (agentId: string) =>
    request<{ content: string }>(`/api/agents/${agentId}/instructions`),
  saveInstructions: (agentId: string, content: string) =>
    request<{ content: string }>(
      `/api/agents/${agentId}/instructions`,
      json("PUT", { content }),
    ),
  memory: (agentId: string) =>
    request<{ content: string }>(`/api/agents/${agentId}/memory`),
  goals: (agentId: string) => request<Goal[]>(`/api/agents/${agentId}/goals`),
  addGoal: (agentId: string, payload: GoalPayload) =>
    request<Goal>(`/api/agents/${agentId}/goals`, json("POST", payload)),
  updateGoal: (agentId: string, slug: string, patch: GoalPatch) =>
    request<Goal>(
      `/api/agents/${agentId}/goals/${encodeURIComponent(slug)}`,
      json("PATCH", patch),
    ),
  routines: (agentId: string) => request<Routine[]>(`/api/agents/${agentId}/routines`),
  addRoutine: (agentId: string, payload: RoutinePayload) =>
    request<Routine>(`/api/agents/${agentId}/routines`, json("POST", payload)),
  updateRoutine: (agentId: string, routineId: string, patch: RoutinePatch) =>
    request<Routine>(
      `/api/agents/${agentId}/routines/${encodeURIComponent(routineId)}`,
      json("PATCH", patch),
    ),
  deleteRoutine: (agentId: string, routineId: string) =>
    request<void>(`/api/agents/${agentId}/routines/${encodeURIComponent(routineId)}`, {
      method: "DELETE",
    }),
  runRoutine: (agentId: string, routineId: string) =>
    request<{ status: "started" }>(
      `/api/agents/${agentId}/routines/${encodeURIComponent(routineId)}/run`,
      { method: "POST" },
    ),
  saveMemory: (agentId: string, content: string) =>
    request<{ content: string }>(
      `/api/agents/${agentId}/memory`,
      json("PUT", { content }),
    ),
  clearMemory: (agentId: string) =>
    request<void>(`/api/agents/${agentId}/memory`, { method: "DELETE" }),
  knowledgeOverview: () => request<KnowledgeOverview>("/api/knowledge/overview"),
  knowledgeBrand: () => request<BrandProfile>("/api/knowledge/brand"),
  refreshKnowledgeBrand: () =>
    request<BrandProfile>("/api/knowledge/brand/refresh", { method: "POST" }),
  knowledgeRules: () => request<{ content: string }>("/api/knowledge/rules"),
  saveKnowledgeRules: (content: string) =>
    request<{ content: string }>("/api/knowledge/rules", json("PUT", { content })),
  knowledgeDocuments: () =>
    request<KnowledgeDocument[]>("/api/knowledge/documents"),
  uploadKnowledgeDocument: async (file: File) =>
    request<KnowledgeDocument>(
      "/api/knowledge/documents",
      json("POST", { name: file.name, data: await toBase64(file) }),
    ),
  deleteKnowledgeDocument: (id: string) =>
    request<void>(`/api/knowledge/documents/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  knowledgeDocumentText: (id: string) =>
    request<{ content: string }>(
      `/api/knowledge/documents/${encodeURIComponent(id)}/text`,
    ),
  knowledgeDocumentFileUrl: (id: string) =>
    `${API_URL}/api/knowledge/documents/${encodeURIComponent(id)}/file`,
  library: (agentId: string) => request<LibraryItem[]>(`/api/agents/${agentId}/library`),
  libraryFileUrl: (agentId: string, path: string) =>
    `${API_URL}/api/agents/${agentId}/library/file?path=${encodeURIComponent(path)}`,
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
  const parsed = JSON.parse(data) as {
    text?: string;
    path?: string;
    kind?: string;
    name?: string;
  };
  const text = parsed.text ?? "";
  if (event === "text") handlers.onText(text);
  if (event === "activity") handlers.onActivity(text);
  if (event === "media") {
    if (parsed.path && parsed.name && (parsed.kind === "image" || parsed.kind === "video")) {
      handlers.onMedia?.({ path: parsed.path, kind: parsed.kind, name: parsed.name });
    }
  }
  if (event === "error") throw new Error(text);
  return event === "done";
}
