/**
 * What apps hand back after a login, until the interface picks it up.
 *
 * The app sends the login window to this device, while the agent may run on a server. The two
 * windows cannot always talk to each other, so the result waits here for a moment.
 */
export type OAuthResult = {
  state: string;
  code: string;
  /** Nur ChatGPT teilt bei der ersten Anmeldung eine eigene Kennung zu. */
  client_id?: string;
};

const WAIT_MS = 5 * 60_000;

// Im Entwicklungsmodus lädt Next.js Dateien neu, deshalb liegt das Fach an globalThis.
const shared = globalThis as typeof globalThis & { oauthInbox?: Map<string, OAuthResult> };
const inbox = (shared.oauthInbox ??= new Map());

/** Legt das Ergebnis ab. Holt es niemand, verschwindet es nach ein paar Minuten. */
export function putResult(result: OAuthResult) {
  inbox.set(result.state, result);
  setTimeout(() => inbox.delete(result.state), WAIT_MS).unref();
}

/** Gibt das Ergebnis genau einmal heraus. */
export function takeResult(state: string): OAuthResult | null {
  const result = inbox.get(state) ?? null;
  inbox.delete(state);
  return result;
}
