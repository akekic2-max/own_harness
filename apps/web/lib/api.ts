import { markAnswering } from "./answering";
import { onPutAway, untilLookedAt } from "./putAway";
import { connection, fileUrl, ownUrl } from "./connection";
import { translate } from "./i18n";
import type { OAuthResult } from "./oauthInbox";
import { loadPreferences } from "./preferences";

/**
 * Ab hier: die Daten, wie der Server sie schickt. Ändert sich dort ein Feld, muss es auch hier
 * geändert werden.
 */
export type Template = {
  key: string;
  label: string;
  tagline: string;
  color: string;
};

/** Which version runs and how far an update is. */
export type UpdateStatus =
  | { managed: false }
  | {
      managed: true;
      /** Date of the installed version. */
      date: string;
      phase: "idle" | "preparing" | "waiting" | "restarting";
      error: string | null;
      latest_date: string | null;
      /** Null when GitHub could not be asked. */
      available: boolean | null;
    };

/** What to update: the harness on this device, or the agent on a server. */
export type UpdatePlace = "device" | "server";

/** A workflow as the person edits it. */
export type SkillDraft = { title: string; description: string; steps: string };

export type Skill = {
  name: string;
  title: string;
  description: string;
  content: string;
  /** Saved by the person from a chat, so they may delete it. */
  own: boolean;
};

export type ModelChoice = { provider: string; model: string; effort?: string | null };

export type Agent = {
  id: string;
  name: string;
  avatar_url: string | null;
  /** Gewählte Figur als „form-gesicht“; ohne Auswahl folgt sie aus der ID. */
  figure: string | null;
  owner: string;
  custom: boolean;
  /** Whether the bot is the person's own; shared bots can be used but not changed. */
  owned: boolean;
  template: Template;
  model: ModelChoice;
  /** Womit der letzte Chat der Person mit diesem Bot endete. */
  last_chat: { id: string; content: string; updated_at: string } | null;
};

export type BuilderAnswer = { question: string; answer: string };

export type GoalDraft = {
  title: string;
  desired_outcome: string;
  next_step: string;
};

/** Eigene Anweisungen eines Bots und die Grundregeln, die für alle Bots gelten. */
export type Instructions = {
  content: string;
  base_rules: string;
  /** Abschnitte der Anweisungen zu Themen, die auch die Grundregeln behandeln. */
  customised_sections: string[];
};

export type GoalStatus = "active" | "paused" | "completed" | "abandoned";

/**
 * „check“ ist die Prüfung, ob ein gemeldetes Ziel wirklich erreicht ist, „unchecked“ ihr Ausfall.
 */
export type GoalUpdateSource = "heartbeat" | "chat" | "check" | "unchecked";

/** What a person sets to measure a goal. */
export type GoalMeasureInput = { unit: string; start: number; target: number };

export type GoalMeasure = GoalMeasureInput & {
  current: number;
  reported_at: string | null;
  reported_by: string | null;
};

/** The public part of a bot, also of one that belongs to somebody else. */
export type BotCard = Pick<
  Agent,
  "id" | "name" | "owner" | "owned" | "avatar_url" | "figure" | "template"
>;

/** Eine Person im Unternehmen mit ihren Bots. Chats und Gedächtnis gehören nicht dazu. */
export type TeamWorkspace = {
  id: string;
  name: string;
  own: boolean;
  /** `usable`: Die angemeldete Person darf mit dem Bot chatten. */
  bots: (BotCard & { usable: boolean })[];
};

/** „off“ und „limit“: Der Bot wäre dran, darf aber heute oder überhaupt nicht von selbst anfangen. */
export type GoalBotState =
  | "asked"
  | "declined"
  | "working"
  | "approval"
  | "question"
  | "failed"
  | "off"
  | "limit"
  | "planned"
  | "idle";

/** A bot on a goal and what it is doing for it right now. */
export type GoalBot = BotCard & {
  task: string;
  /** Who coordinates right now; a stand-in when the chosen bot does not work by itself. */
  leads: boolean;
  /** Who was chosen to coordinate. */
  should_lead: boolean;
  state: GoalBotState;
  next_at: string | null;
  /** Whether the person decides if this bot takes part. */
  may_agree: boolean;
};

export type ChosenBot = { agent_id: string; task: string; leads: boolean };

export type GoalUpdate = {
  agent_id: string;
  agent_name: string;
  id: number;
  created_at: string;
  done: string;
  state: string;
  needs_user: string | null;
  /** What the person answered to `needs_user`. */
  answer: string | null;
  source: GoalUpdateSource;
};

export type DashboardGoal = {
  /** The bot through which the person deals with the goal; their own one if there is any. */
  agent_id: string;
  agent_name: string;
  slug: string;
  title: string;
  status: GoalStatus;
  created: string;
  updated: string;
  desired_outcome: string;
  current_state: string;
  next_step: string;
  /** What the bot keeps about this project, as a Markdown list. */
  notes: string;
  /** Notes from ongoing work that are not part of the goal yet, as a Markdown list. */
  open_notes: string;
  waiting: boolean;
  last_update: GoalUpdate | null;
  /** Files from the last report that exist in the bot's workspace. */
  result_files: string[];
  /** Names of the results all bots of the goal share. */
  results: string[];
  working: boolean;
  run_error: string | null;
  started: boolean;
  proposed_by: string | null;
  may_start: boolean;
  may_edit: boolean;
  may_run: boolean;
  measure: GoalMeasure | null;
  team: GoalBot[];
};

export type GoalAssistAnswer = { question: string; answer: string };

export type GoalAssistPayload = {
  title: string;
  desired_outcome: string;
  answers: GoalAssistAnswer[];
};

export type GoalAssist = {
  questions: string[];
  draft: GoalDraft | null;
};

export type GoalPayload = {
  title: string;
  desired_outcome: string;
  next_step: string;
  current_state?: string;
  measure?: GoalMeasureInput | null;
};

export type GoalPatch = Partial<{
  title: string;
  status: GoalStatus;
  desired_outcome: string;
  current_state: string;
  next_step: string;
  measure: GoalMeasureInput | null;
}>;

export type RoutineKind = "dreaming" | "heartbeat" | "custom";

export type Routine = {
  id: string;
  agent_id: string;
  name: string;
  kind: RoutineKind;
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
  instructions: string;
};

/** Was sich an einem Bot ändern lässt. Die Kurzbeschreibung nur bei einem eigenen. */
export type AgentPatch = { name?: string; tagline?: string; figure?: string };

export type NewAgentPayload = {
  name: string;
  tagline: string;
  color: string;
  instructions: string;
  model?: ModelChoice;
  figure: string;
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
  status: "ready" | "login" | "sign_in" | "missing";
  /** False for a plan: there the person signs in to ChatGPT or Claude Code. */
  needs_key: boolean;
  hint: string;
  models: ProviderModel[];
  recommended: string;
  /** Whether bots without their own model use it; only the list of all providers says so. */
  chosen?: boolean;
};

/** What the agent says about itself and the person when the interface starts. */
export type Setup = {
  /** Whether a model provider is connected. */
  ready: boolean;
  /** Whether this person has been through the onboarding, in any window. */
  finished: boolean;
  file_token: string;
  person: { name: string; is_admin: boolean };
  /** Whether the agent knows what to call this person. Older servers do not say. */
  named?: boolean;
  team: boolean;
};

export type TeamPerson = { id: string; name: string; active: boolean; invited: boolean; admin: boolean };

/** Was eine neue Person bekommt: einen Link oder, ohne https-Adresse, einen Code zum Abtippen. */
export type Invitation =
  | { name: string; link: string; days: number; /** Meldet die bisherigen Geräte ab. */ replaces: boolean }
  | { name: string; code: string };

/** Ob Einladen mit einem Link geht und welcher Link von Tailscale darin steckt. */
export type InvitationSettings = { possible: boolean; share_link: string | null };

export type SharedBot = {
  id: string;
  name: string;
  owner_id: string;
  owner: string;
  shared_with: string[];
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

export type ConsultStatus = "running" | "done" | "error";

export type Consult = {
  id: string;
  agent_id: string;
  name: string;
  status: ConsultStatus;
};

/** What the person decides: changed details come as text, `message` goes to the bot. */
export type ApprovalDecision =
  | { decision: "approved" | "always" | "rejected" }
  | { decision: "edited"; args: Record<string, string> }
  | { decision: "responded"; message: string };

/** An app action the bot paused on until the person decides. */
export type Approval = {
  id: string;
  tool: string;
  app: string;
  action: string;
  /** `json` marks values that are not plain text, e.g. numbers and lists. */
  args: { name: string; value: string; json?: boolean }[];
  status: "pending" | "expired" | ApprovalDecision["decision"];
  /** The person's answer to the bot. */
  message?: string;
  /** Paid orders at fal.ai that are still open. */
  warning?: string;
};

/** An open approval outside its chat: the card plus the bot, the chat and the bot's own words. */
export type PendingApproval = Approval & {
  agent_id: string;
  chat_id: string;
  chat_title: string;
  note: string;
  created_at: string;
};

export type Message = {
  role: "user" | "assistant";
  content: string;
  error: string | null;
  media?: MediaItem[] | null;
  consults?: Consult[] | null;
  approvals?: Approval[] | null;
  /** Fehlt bei einer Nachricht, die gerade erst geschrieben wurde. */
  created_at?: string;
};

export type GroupLastMessage = {
  role: "user" | "assistant";
  agent_id: string | null;
  content: string;
};

export type Group = {
  id: string;
  title: string;
  members: string[];
  created_at: string;
  updated_at: string;
  last_message: GroupLastMessage | null;
};

export type GroupMessage = {
  id: number;
  role: "user" | "assistant";
  agent_id: string | null;
  content: string;
  error: string | null;
  media: MediaItem[] | null;
  created_at: string;
};

export type GroupStreamEvent =
  | { event: "turn"; agent_id: string; name: string }
  | { event: "delta"; agent_id: string; text: string }
  | { event: "media"; agent_id: string; path: string; kind: MediaItem["kind"]; name: string }
  | { event: "turn_done"; agent_id: string; error: string | null }
  | { event: "done"; replies: number; limit_reached: boolean }
  | { event: "error"; text: string };

export type CatalogTool = {
  key: string;
  name: string;
  description: string;
  domain: string;
  url: string;
  /** Where to create an API key; empty for apps with a login. */
  key_page: string;
  /** Where the admin creates the team's own app first; empty if the app needs none. */
  app_page: string;
  /** Whether the team's own app is already saved. */
  app_saved: boolean;
};

/** Whether a bot is a member of a Slack workspace. */
export type SlackMembership = {
  /** Creates the bot's Slack app, already filled in. */
  create_link: string;
  member: boolean;
  /** What the owner sends the bot in Slack, so it knows them; null if no code is needed. */
  code: string | null;
  online: boolean;
};

/** The team's own app at a service like Slack. */
export type AppClient = { client_id: string; client_secret: string };

export type Connection = {
  key: string;
  name: string;
  /** Actions of this app the bot may run without asking. */
  allowed: { tool: string; action: string }[];
};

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
  /** Felder mit eigenen Angaben. Sie bleiben, auch wenn die Dokumente neu gelesen werden. */
  edited: BrandField[];
};

/** Alles, was man am Markenprofil selbst ändern kann. */
export type BrandValues = {
  brand_name: string;
  description: string;
  brief: string;
  audience: string;
  positioning: string;
  notes: string;
  colors: Pick<BrandColor, "hex" | "name" | "role">[];
  fonts: Pick<BrandFont, "family" | "role">[];
  tone_summary: string;
  traits: string[];
  do: string[];
  dont: string[];
  examples: BrandToneExample[];
};
export type BrandField = keyof BrandValues;
/** `null` verwirft die eigene Angabe, dann gilt wieder das Dokument. */
export type BrandChanges = { [Field in BrandField]?: BrandValues[Field] | null };

export type FlagKind = "fehlt" | "falsch" | "widerspruch";

export type FlagStatus = "offen" | "erledigt" | "verworfen";

export type Flag = {
  id: number;
  agent_id: string;
  agent_name: string;
  kind: FlagKind;
  topic: string;
  description: string;
  suggestion: string | null;
  source: string | null;
  status: FlagStatus;
  curator_note: string | null;
  created_at: string;
  resolved_at: string | null;
};

/** Ein Bot, von dem Wissen stammt. Es gibt ihn vielleicht nicht mehr. */
export type OriginBot = { id: string; name: string };

export type FachwissenEntry = {
  path: string;
  title: string;
  updated_at: string;
  size: number;
  /** Bots, aus deren Chats oder Meldungen das Thema stammt. Leer, wenn es nicht gespeichert ist. */
  agents: OriginBot[];
};

export type FachwissenFile = { path: string; content: string };

export type CuratorRunStatus = "running" | "ok" | "error";

export type CuratorRun = {
  id: number;
  started_at: string;
  finished_at: string | null;
  status: CuratorRunStatus;
  summary: string | null;
  error: string | null;
};

export type CuratorStatus = {
  time: string;
  enabled: boolean;
  running: boolean;
  last_run: CuratorRun | null;
  open_flags: number;
};

export type CuratorPatch = Partial<{ time: string; enabled: boolean }>;

export type ChangeAction = "created" | "updated" | "deleted";

export type KnowledgeChange = {
  id: number;
  run_id: number | null;
  path: string;
  action: ChangeAction;
  reason: string;
  source: string;
  before: string | null;
  after: string | null;
  created_at: string;
  reverted_at: string | null;
  agents: OriginBot[];
};

export type StreamHandlers = {
  onText: (text: string) => void;
  onActivity: (label: string) => void;
  onMedia?: (item: MediaItem) => void;
  onConsult?: (consult: Consult) => void;
  onApproval?: (approval: Approval) => void;
};

type Address = { url: string; code: string };

/** Send a request to the agent with the access code and the current UI language. */
function callAgent(path: string, init?: RequestInit, agent: Address = connection()): Promise<Response> {
  const { url, code } = agent;
  const headers = new Headers(init?.headers);
  if (code) headers.set("Authorization", `Bearer ${code}`);
  headers.set("X-UI-Language", loadPreferences().language);
  return fetch(`${url}${path}`, { ...init, headers });
}

/** Eine normale Anfrage. Fehler kommen als Ausnahme mit einem Text, den man anzeigen kann. */
async function request<T>(path: string, init?: RequestInit, agent?: Address): Promise<T> {
  const response = await callAgent(path, init, agent);
  if (!response.ok) {
    throw await errorOf(response);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

/** Ein Fehler, den der Agent meldet, manchmal mit einem Link, der weiterhilft. */
export class AgentError extends Error {
  constructor(
    message: string,
    readonly link?: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

/** Ob der Agent antwortet, aber den Zugangscode nicht annimmt. */
export const isLockedOut = (failure: unknown) => failure instanceof AgentError && failure.status === 401;

/** Die Adresse fürs Handy. `code` fehlt auf einem Server, dort hat jede Person ihren eigenen. */
export type PhoneAccess = { url: string | null; code: string | null };

/** Ein anderer PC im Tailscale-Netz, auf dem eine Harness antwortet. */
export type NearbyPc = { name: string; url: string };

/** Der kurze Code, mit dem ein anderer PC an diese Bots kommt. */
export type ShownCode = { url: string; code: string; minutes: number };

/** Der Server liefert Fehler meist schon als lesbaren Satz. Sonst steht hier ein allgemeiner. */
async function errorOf(response: Response): Promise<Error> {
  const fallback = () =>
    translate(loadPreferences().language, "common.api.error", { status: response.status });
  try {
    const body: { detail?: string; link?: string } = await response.json();
    return new AgentError(body.detail ?? fallback(), body.link, response.status);
  } catch {
    // Startet der Agent gerade neu, antwortet Tailscale an seiner Stelle. Für die App ist er dann einfach weg, und
    // das meldet auch der Browser sonst als TypeError.
    return [502, 503, 504].includes(response.status) ? new TypeError(fallback()) : new AgentError(fallback(), undefined, response.status);
  }
}

const thisDevice = (): Address => ({ url: ownUrl(), code: "" });

// Ist die App mit einem Server verbunden, läuft die Oberfläche trotzdem auf diesem Gerät. Beide
// lassen sich deshalb getrennt aktualisieren.
const updateAddress = (place: UpdatePlace) =>
  place === "device" ? thisDevice() : connection();

// Damit beginnt jeder Start. Ist der andere PC aus, soll die App das bald sagen und nicht minutenlang warten.
const SETUP_MS = 8000;

const goalPath = (slug: string, rest = "") => `/api/goals/${encodeURIComponent(slug)}${rest}`;

/** Alle Aufrufe an den Agent an einem Ort. Kein anderer Teil der Oberfläche kennt die Adressen. */
export const api = {
  setup: (agent?: Address) => request<Setup>("/api/setup", { signal: AbortSignal.timeout(SETUP_MS) }, agent),
  /** Gesucht wird immer von diesem PC aus, auch wenn die App gerade mit einem anderen arbeitet. */
  nearbyPcs: () => request<NearbyPc[]>("/api/pcs/nearby", undefined, thisDevice()),
  showPcCode: () => request<ShownCode>("/api/pcs/code", { method: "POST" }),
  pair: (url: string, code: string) =>
    request<{ access_code: string }>("/api/pair", json("POST", { code }), { url, code: "" }),
  finishSetup: () => request<void>("/api/setup/finished", { method: "PUT" }),
  saveMyName: (name: string) => request<{ name: string }>("/api/setup/name", json("PUT", { name })),
  saveProviderKey: (provider: string, key: string) =>
    request<Provider>(`/api/providers/${provider}/key`, json("PUT", { key })),
  /** OpenAI sends the person back to the port this interface runs on. */
  startChatGptLogin: () =>
    request<{ url: string; state: string }>(
      "/api/providers/chatgpt/login",
      json("POST", { port: Number(window.location.port || 80) }),
    ),
  completeChatGptLogin: (result: OAuthResult) =>
    request<Provider>("/api/providers/chatgpt/login/complete", json("POST", result)),
  /** `confirmed` is false when only this device forgot the login. */
  signOutOfChatGpt: () =>
    request<{ confirmed: boolean }>("/api/providers/chatgpt/login", { method: "DELETE" }),
  saveDefaultModel: (choice: { provider: string; model: string }) =>
    request<void>("/api/setup/model", json("PUT", choice)),
  updateStatus: (place: UpdatePlace) =>
    request<UpdateStatus>("/api/update", undefined, updateAddress(place)),
  startUpdate: (place: UpdatePlace) =>
    request<void>("/api/update", { method: "PUT" }, updateAddress(place)),
  workspaces: () => request<TeamWorkspace[]>("/api/workspaces"),
  people: () => request<TeamPerson[]>("/api/people"),
  invitations: () => request<InvitationSettings>("/api/people/invitations"),
  saveShareLink: (link: string) =>
    request<void>("/api/people/invitations/share-link", json("PUT", { link })),
  invitePerson: (name: string, byLink: boolean) =>
    request<Invitation>(byLink ? "/api/people/invitations" : "/api/people", json("POST", { name })),
  inviteAgain: (id: string, byLink: boolean) =>
    request<Invitation>(`/api/people/${id}/${byLink ? "invitation" : "code"}`, { method: "POST" }),
  withdrawInvitation: (id: string) =>
    request<void>(`/api/people/${id}/invitation`, { method: "DELETE" }),
  join: (url: string, code: string) =>
    request<{ access_code: string }>("/api/join", json("POST", { code }), { url, code: "" }),
  lockPerson: (id: string) => request<void>(`/api/people/${id}`, { method: "DELETE" }),
  setAdmin: (id: string, admin: boolean) =>
    request<void>(`/api/people/${id}/admin`, json("PUT", { admin })),
  teamBots: () => request<SharedBot[]>("/api/people/bots"),
  shareBot: (id: string, personIds: string[]) =>
    request<void>(`/api/people/bots/${id}`, json("PUT", { person_ids: personIds })),
  pushKey: () => request<{ key: string }>("/api/push/key"),
  addPushDevice: (device: PushSubscriptionJSON) =>
    request<void>("/api/push/devices", json("PUT", device)),
  removePushDevice: (endpoint: string) =>
    request<void>("/api/push/devices", json("DELETE", { endpoint })),
  phone: () => request<PhoneAccess>("/api/phone"),
  connectPhone: () => request<PhoneAccess>("/api/phone", { method: "POST" }),
  newPhoneCode: () => request<PhoneAccess>("/api/phone/code", { method: "POST" }),
  botNotifies: (agentId: string) => request<{ on: boolean }>(`/api/push/agents/${agentId}`),
  setBotNotifies: (agentId: string, on: boolean) =>
    request<void>(`/api/push/agents/${agentId}`, json("PUT", { on })),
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
  groups: () => request<Group[]>("/api/groups"),
  createGroup: (title: string, agent_ids: string[]) =>
    request<Group>("/api/groups", json("POST", { title, agent_ids })),
  updateGroup: (groupId: string, patch: { title?: string; agent_ids?: string[] }) =>
    request<Group>(`/api/groups/${groupId}`, json("PATCH", patch)),
  deleteGroup: (groupId: string) =>
    request<void>(`/api/groups/${groupId}`, { method: "DELETE" }),
  groupMessages: (groupId: string) =>
    request<GroupMessage[]>(`/api/groups/${groupId}/messages`),
  catalog: () => request<CatalogTool[]>("/api/tools"),
  workingAgents: () => request<string[]>("/api/activity"),
  pendingApprovals: () => request<PendingApproval[]>("/api/approvals"),
  disallowTool: (agentId: string, tool: string) =>
    request<void>(`/api/agents/${agentId}/allowed-tools/${encodeURIComponent(tool)}`, {
      method: "DELETE",
    }),
  connections: (agentId: string) => request<Connection[]>(`/api/agents/${agentId}/tools`),
  connectUrl: (agentId: string, url: string) =>
    request<{ status: "login" | "connected"; url?: string; state?: string; key?: string }>(
      `/api/agents/${agentId}/tools/url`,
      json("POST", { url, ui_origin: window.location.origin }),
    ),
  connectWithKey: (agentId: string, app: string, key: string) =>
    request<void>(`/api/agents/${agentId}/tools/${app}/key`, json("PUT", { key })),
  saveAppClient: (app: string, client: AppClient) =>
    request<void>(`/api/tools/${app}/client`, json("PUT", client)),
  slack: (agentId: string) => request<SlackMembership>(`/api/agents/${agentId}/slack`),
  startSlackLogin: (agentId: string) =>
    request<{ url: string; state: string }>(
      `/api/agents/${agentId}/slack/login`,
      json("POST", { ui_origin: window.location.origin }),
    ),
  finishSlackLogin: (agentId: string, result: { state: string; code: string }) =>
    request<void>(`/api/agents/${agentId}/slack/complete`, json("POST", result)),
  joinSlack: (agentId: string, tokens: { bot_token: string; app_token: string }) =>
    request<void>(`/api/agents/${agentId}/slack`, json("PUT", tokens)),
  leaveSlack: (agentId: string) =>
    request<void>(`/api/agents/${agentId}/slack`, { method: "DELETE" }),
  completeLogin: (result: { state: string; code: string }) =>
    request<void>("/api/oauth/complete", json("POST", result)),
  disconnect: (agentId: string, key: string) =>
    request<void>(`/api/agents/${agentId}/tools/${key}`, { method: "DELETE" }),
  providers: (refresh = false) =>
    request<Provider[]>(`/api/providers${refresh ? "?refresh=true" : ""}`),
  setModel: (agentId: string, choice: ModelChoice) =>
    request<ModelChoice>(`/api/agents/${agentId}/model`, json("PUT", choice)),
  updateAgent: (agentId: string, patch: AgentPatch) =>
    request<Agent>(`/api/agents/${agentId}`, json("PATCH", patch)),
  uploadAvatar: async (agentId: string, file: File) =>
    request<Agent>(
      `/api/agents/${agentId}/avatar`,
      json("POST", { name: file.name, data: await toBase64(file) }),
    ),
  deleteAvatar: (agentId: string) =>
    request<void>(`/api/agents/${agentId}/avatar`, { method: "DELETE" }),
  skills: (agentId: string) => request<Skill[]>(`/api/agents/${agentId}/skills`),
  draftSkill: (chatId: string) =>
    request<SkillDraft>(`/api/chats/${chatId}/skill-draft`, { method: "POST" }),
  addSkill: (agentId: string, skill: SkillDraft) =>
    request<{ name: string }>(`/api/agents/${agentId}/skills`, json("POST", skill)),
  deleteSkill: (agentId: string, name: string) =>
    request<void>(`/api/agents/${agentId}/skills/${encodeURIComponent(name)}`, {
      method: "DELETE",
    }),
  instructions: (agentId: string) =>
    request<Instructions>(`/api/agents/${agentId}/instructions`),
  saveInstructions: (agentId: string, content: string) =>
    request<Instructions>(
      `/api/agents/${agentId}/instructions`,
      json("PUT", { content }),
    ),
  memory: (agentId: string) =>
    request<{ content: string }>(`/api/agents/${agentId}/memory`),
  allGoals: () => request<DashboardGoal[]>("/api/goals"),
  assistGoal: (agentId: string, payload: GoalAssistPayload) =>
    request<GoalAssist>(`/api/agents/${agentId}/goals/assist`, json("POST", payload)),
  addGoal: (agentId: string, payload: GoalPayload) =>
    request<{ slug: string }>(`/api/agents/${agentId}/goals`, json("POST", payload)),
  updateGoal: (slug: string, patch: GoalPatch) =>
    request<unknown>(goalPath(slug), json("PATCH", patch)),
  deleteGoal: (slug: string) => request<void>(goalPath(slug), { method: "DELETE" }),
  goalUpdates: (slug: string) => request<GoalUpdate[]>(goalPath(slug, "/updates")),
  goalResultUrl: (slug: string, name: string) =>
    fileUrl(goalPath(slug, `/results/file?name=${encodeURIComponent(name)}`)),
  goalCandidates: (slug: string) => request<BotCard[]>(goalPath(slug, "/candidates")),
  suggestGoalBots: (slug: string) =>
    request<ChosenBot[]>(goalPath(slug, "/suggestion"), { method: "POST" }),
  chooseGoalBots: (slug: string, bots: ChosenBot[]) =>
    request<unknown>(goalPath(slug, "/bots"), json("PUT", { bots })),
  letBotJoin: (slug: string, agentId: string, agreed: boolean) =>
    request<unknown>(goalPath(slug, `/bots/${agentId}/consent`), json("PUT", { agreed })),
  runGoal: (agentId: string, slug: string) =>
    request<unknown>(`/api/agents/${agentId}/goals/${encodeURIComponent(slug)}/run`, {
      method: "POST",
    }),
  answerGoal: (agentId: string, slug: string, answer: string) =>
    request<unknown>(
      `/api/agents/${agentId}/goals/${encodeURIComponent(slug)}/answer`,
      json("POST", { answer }),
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
  knowledgeBrand: () => request<BrandProfile>("/api/knowledge/brand"),
  editKnowledgeBrand: (changes: BrandChanges) =>
    request<BrandProfile>("/api/knowledge/brand", json("PATCH", changes)),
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
    fileUrl(`/api/knowledge/documents/${encodeURIComponent(id)}/file`),
  knowledgeFlags: (status: FlagStatus = "offen") =>
    request<Flag[]>(`/api/knowledge/flags?status=${status}`),
  updateFlag: (id: number, status: "verworfen" | "offen") =>
    request<Flag>(`/api/knowledge/flags/${id}`, json("PATCH", { status })),
  fachwissen: () => request<FachwissenEntry[]>("/api/knowledge/fachwissen"),
  fachwissenFile: (name: string) =>
    request<FachwissenFile>(`/api/knowledge/fachwissen/${encodeURIComponent(name)}`),
  curator: () => request<CuratorStatus>("/api/knowledge/curator"),
  updateCurator: (patch: CuratorPatch) =>
    request<CuratorStatus>("/api/knowledge/curator", json("PUT", patch)),
  runCurator: () =>
    request<{ status: "started" }>("/api/knowledge/curator/run", { method: "POST" }),
  knowledgeChanges: (limit = 100) =>
    request<KnowledgeChange[]>(`/api/knowledge/changes?limit=${limit}`),
  revertChange: (id: number) =>
    request<KnowledgeChange>(`/api/knowledge/changes/${id}/revert`, { method: "POST" }),
  library: (agentId: string) => request<LibraryItem[]>(`/api/agents/${agentId}/library`),
  fileText: async (url: string) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(response.statusText);
    return response.text();
  },
  libraryFileUrl: (agentId: string, path: string) =>
    fileUrl(`/api/agents/${agentId}/library/file?path=${encodeURIComponent(path)}`),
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

/**
 * Dateien gehen als Text an den Server. Das läuft in Stücken, weil der Browser bei großen Dateien
 * sonst abbricht.
 */
async function toBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** Bausteine für eine Anfrage mit Inhalt. */
function json(method: string, body: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

/** What a turn sends: a new message (with uploaded file paths), a redo or an approval decision. */
export type TurnInput =
  | { content: string; files: string[] }
  | { regenerate: true }
  | { approvalId: string; answer: ApprovalDecision };

/**
 * Neue Nachricht, neu erzeugen und Freigabe haben eigene Adressen, liefern aber alle eine laufende
 * Antwort.
 */
function turnRequest(input: TurnInput): { path: string; body?: string } {
  if ("regenerate" in input) return { path: "regenerate" };
  if ("approvalId" in input) {
    return {
      path: `approvals/${encodeURIComponent(input.approvalId)}`,
      body: JSON.stringify(input.answer),
    };
  }
  return { path: "messages", body: JSON.stringify(input) };
}

/** Die Verbindung riss mitten in einer Antwort ab. Der Bot arbeitet weiter, man kann ihm wieder folgen. */
export class ConnectionLost extends Error {}

/**
 * Beendet die laufende Antwort. Die Verbindung zu trennen reicht nicht, der Bot würde weiterarbeiten.
 * Klappt es nicht, sieht man das daran, dass er weiterschreibt.
 */
export const stopAnswer = (place: "chats" | "groups", id: string) =>
  void request<void>(`/api/${place}/${id}/answer`, { method: "DELETE" }).catch(() => {});

/** Send a message and stream the answer. Resolves when the turn ends; throws on errors. */
export async function streamMessage(
  chatId: string,
  input: TurnInput,
  handlers: StreamHandlers,
  signal: AbortSignal,
): Promise<void> {
  const { path, body } = turnRequest(input);
  await streamEvents(
    `/api/chats/${chatId}/${path}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      signal,
    },
    chatEvents(handlers),
  );
}

/**
 * Folgt der laufenden Antwort eines Chats von ihrem Anfang an. Antwortet niemand, endet das sofort und
 * `onOpen` wird nicht gerufen.
 */
export const followAnswer = (
  chatId: string,
  handlers: StreamHandlers,
  signal: AbortSignal,
  onOpen: () => Promise<void>,
) => streamEvents(`/api/chats/${chatId}/answer`, { signal }, chatEvents(handlers), onOpen);

/** Verteilt die Ereignisse einer Antwort auf ihre Empfänger. */
function chatEvents(handlers: StreamHandlers): OnEvent {
  return (event, parsed) => {
    const text = typeof parsed.text === "string" ? parsed.text : "";
    if (event === "text") handlers.onText(text);
    if (event === "activity") handlers.onActivity(text);
    if (event === "consult") {
      const consult = parseConsult(parsed);
      if (consult) handlers.onConsult?.(consult);
    }
    if (event === "approval") handlers.onApproval?.(parsed as Approval);
    if (event === "media") {
      if (
        typeof parsed.path === "string" &&
        typeof parsed.name === "string" &&
        (parsed.kind === "image" || parsed.kind === "video")
      ) {
        handlers.onMedia?.({ path: parsed.path, kind: parsed.kind, name: parsed.name });
      }
    }
    if (event === "error") throw new Error(text);
    return event === "done";
  };
}

/** Parse a `consult` SSE payload, returning null when it is incomplete. */
function parseConsult(parsed: ParsedEvent): Consult | null {
  const status = parsed.status;
  if (
    typeof parsed.id !== "string" ||
    typeof parsed.agent_id !== "string" ||
    typeof parsed.name !== "string" ||
    (status !== "running" && status !== "done" && status !== "error")
  ) {
    return null;
  }
  return {
    id: parsed.id,
    agent_id: parsed.agent_id,
    name: parsed.name,
    status,
  };
}

/** @-handle of a bot: its name with spaces replaced by hyphens, e.g. "Kampagnen-Agent" -> "@Kampagnen-Agent". */
export function mentionHandle(name: string): string {
  return `@${name.trim().replace(/\s+/g, "-")}`;
}

/** Send a message to a group and stream every bot turn. Resolves after `done`; throws on errors. */
export async function sendGroupMessage(
  groupId: string,
  content: string,
  onEvent: (event: GroupStreamEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  await streamEvents(
    `/api/groups/${groupId}/messages`,
    { ...json("POST", { content }), signal },
    groupEvents(onEvent),
  );
}

/** Wie `followAnswer`, für einen Gruppenchat. */
export const followGroupAnswer = (
  groupId: string,
  onEvent: (event: GroupStreamEvent) => void,
  signal: AbortSignal,
  onOpen: () => Promise<void>,
) => streamEvents(`/api/groups/${groupId}/answer`, { signal }, groupEvents(onEvent), onOpen);

/** Prüft die Ereignisse eines Gruppenchats und gibt sie weiter. */
function groupEvents(onEvent: (event: GroupStreamEvent) => void): OnEvent {
  return (event, parsed) => {
    const agentId = typeof parsed.agent_id === "string" ? parsed.agent_id : null;
    if (event === "turn" && agentId) {
      onEvent({
        event: "turn",
        agent_id: agentId,
        name: typeof parsed.name === "string" ? parsed.name : "Bot",
      });
    }
    if (event === "delta" && agentId) {
      onEvent({
        event: "delta",
        agent_id: agentId,
        text: typeof parsed.text === "string" ? parsed.text : "",
      });
    }
    if (event === "media" && agentId) {
      if (
        typeof parsed.path === "string" &&
        typeof parsed.name === "string" &&
        (parsed.kind === "image" || parsed.kind === "video")
      ) {
        onEvent({
          event: "media",
          agent_id: agentId,
          path: parsed.path,
          kind: parsed.kind,
          name: parsed.name,
        });
      }
    }
    if (event === "turn_done" && agentId) {
      onEvent({
        event: "turn_done",
        agent_id: agentId,
        error: typeof parsed.error === "string" ? parsed.error : null,
      });
    }
    if (event === "done") {
      onEvent({
        event: "done",
        replies: typeof parsed.replies === "number" ? parsed.replies : 0,
        limit_reached: parsed.limit_reached === true,
      });
      return true;
    }
    if (event === "error") {
      const text =
        typeof parsed.text === "string"
          ? parsed.text
          : translate(loadPreferences().language, "common.api.errorGeneric");
      onEvent({ event: "error", text });
      throw new Error(text);
    }
    return false;
  };
}

type ParsedEvent = Record<string, unknown>;
type OnEvent = (event: string, parsed: ParsedEvent) => boolean | void;

/** Jede Antwort eines Bots läuft hier durch: im Chat, in der Gruppe und nach einer Freigabe. */
const streamEvents = (...request: Parameters<typeof readEvents>) => markAnswering(readEvents(...request));

/** Send a request to an SSE endpoint and hand each `event:`/`data:` block to `onEvent`; stop when it returns true. */
async function readEvents(
  path: string,
  init: RequestInit,
  onEvent: OnEvent,
  onOpen?: () => Promise<void>,
): Promise<void> {
  await untilLookedAt();
  const response = await callAgent(path, init);
  if (response.status === 204) return;
  if (!response.ok || !response.body) {
    throw await errorOf(response);
  }
  await onOpen?.();
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  // Auf einem weggelegten Handy liest niemand mit. Der Agent hielte die Antwort sonst für gelesen und schickte keine
  // Mitteilung. Abgebrochen wird erst hier, wo die Nachricht sicher angekommen ist.
  const stopListening = onPutAway(() => void reader.cancel());
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read().catch((failure: Error) => {
        throw new ConnectionLost(failure.message);
      });
      if (done) throw new ConnectionLost(translate(loadPreferences().language, "common.chat.aborted"));
      buffer += value;
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() ?? "";
      for (const block of blocks) {
        const event = /^event: (.*)$/m.exec(block)?.[1];
        const data = /^data: (.*)$/m.exec(block)?.[1];
        if (!event || data === undefined) continue;
        const parsed = JSON.parse(data) as ParsedEvent;
        if (onEvent(event, parsed) === true) return;
      }
    }
  } finally {
    stopListening();
  }
}
