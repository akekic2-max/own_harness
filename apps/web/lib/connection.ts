/** Where the agent runs and how this device reaches it. Kept in this browser only. */
export type AgentConnection = {
  url: string;
  /** Empty when the agent runs on this device. */
  code: string;
  /** Opens images and downloads, so the access code never appears in an address. */
  fileToken: string;
};

export const CONNECTION = "connection";

const LOCAL_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

/**
 * Ob diese Seite über Tailscale von einem anderen Gerät kommt: auf dem Handy oder nach einer Einladung. Nur dann
 * läuft sie über https. Dort, wo der Agent installiert ist, öffnet man sie immer über localhost.
 */
export const isOpenedRemotely = () => window.location.protocol === "https:";

/** Ob die Seite im Fenster der App läuft und nicht in einem Browser. Das vermerkt apps/desktop/windowButtons.cjs. */
export const isAppWindow = () => document.documentElement.hasAttribute("data-app-window");

/** Der Agent, der zu dieser Seite gehört. Über Tailscale liegen beide unter derselben Adresse. */
export const ownUrl = () => (isOpenedRemotely() ? window.location.origin : LOCAL_URL);

// Was hinter „#“ steht, schickt der Browser nie an einen Server. So bleibt der Code zwischen den Geräten.
const CODE_MARK = "#code=";
// Steht auch in apps/invite/invitation.js und apps/device/harness_device/server_app.py.
const INVITATION_MARK = "#einladung=";
/** So beginnt jeder Einladungscode, siehe apps/api/harness_api/invitations.py. */
export const INVITATION_PREFIX = "inv_";

/** Die Adresse im QR-Code. Sie bringt den Zugangscode gleich mit. */
export const phoneLink = (url: string, code: string) => `${url}/${CODE_MARK}${encodeURIComponent(code)}`;

function codeAfter(mark: string): string | null {
  const { hash } = window.location;
  return hash.startsWith(mark) ? decodeURIComponent(hash.slice(mark.length)) : null;
}

/** Der Zugangscode aus dem QR-Code, mit dem diese Seite geöffnet wurde. */
export const phoneLinkCode = () => codeAfter(CODE_MARK);

/** Der Code aus der Einladung, mit der die App installiert wurde. Sie öffnet sich jedes Mal mit ihm. */
export const invitationCode = () => codeAfter(INVITATION_MARK);

/**
 * Wo der Agent läuft, so wie es beim Einrichten gespeichert wurde. „null“ heißt: noch nicht
 * eingerichtet.
 */
export function savedConnection(): AgentConnection | null {
  try {
    return JSON.parse(localStorage.getItem(CONNECTION) ?? "null") as AgentConnection | null;
  } catch {
    return null;
  }
}

/** Für Anfragen: die gespeicherte Verbindung, sonst der Agent, der zu dieser Seite gehört. */
export function connection(): AgentConnection {
  return savedConnection() ?? { url: ownUrl(), code: "", fileToken: "" };
}

export function saveConnection(next: AgentConnection) {
  localStorage.setItem(CONNECTION, JSON.stringify(next));
}

/** Löscht die gespeicherte Verbindung. */
export function forgetConnection() {
  localStorage.removeItem(CONNECTION);
}

/** Auf einem Gerät, das die App über Tailscale öffnet: trennt die Verbindung und fragt neu nach dem Zugangscode. */
export function switchAgent() {
  forgetConnection();
  window.location.reload();
}

/**
 * Der Browser meldet einen Agent, der nicht antwortet, nur als TypeError ohne Grund. Ein ausgeschalteter PC
 * antwortet gar nicht, dann läuft die Zeit ab.
 */
export const isUnreachable = (failure: unknown) =>
  failure instanceof TypeError || (failure instanceof DOMException && failure.name === "TimeoutError");

// Eine Tailscale-Adresse wird oft ohne „http://“ und Port kopiert.
export function agentUrl(input: string): string | null {
  const text = input.trim();
  try {
    const url = new URL(/^https?:\/\//.test(text) ? text : `http://${text}`);
    if (!url.port && url.protocol === "http:") url.port = "8000";
    return url.origin;
  } catch {
    return null;
  }
}

/** Address of an image or download the browser opens by itself. */
export function fileUrl(path: string): string {
  const { url, fileToken } = connection();
  if (!fileToken) return `${url}${path}`;
  return `${url}${path}${path.includes("?") ? "&" : "?"}file_token=${fileToken}`;
}
