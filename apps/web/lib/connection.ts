/** Where the agent runs and how this device reaches it. Kept in this browser only. */
export type AgentConnection = {
  url: string;
  /** Empty when the agent runs on this device. */
  code: string;
  /** Opens images and downloads, so the access code never appears in an address. */
  fileToken: string;
};

const KEY = "connection";

export const LOCAL_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

/**
 * Wo der Agent läuft, so wie es beim Einrichten gespeichert wurde. „null“ heißt: noch nicht
 * eingerichtet.
 */
export function savedConnection(): AgentConnection | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null") as AgentConnection | null;
  } catch {
    return null;
  }
}

/** Für Anfragen: die gespeicherte Verbindung, sonst der Agent auf diesem Gerät. */
export function connection(): AgentConnection {
  return savedConnection() ?? { url: LOCAL_URL, code: "", fileToken: "" };
}

export function saveConnection(next: AgentConnection) {
  localStorage.setItem(KEY, JSON.stringify(next));
}

/** Danach beginnt die App wieder mit der Frage, wo der Agent läuft. */
export function forgetConnection() {
  localStorage.removeItem(KEY);
}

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
