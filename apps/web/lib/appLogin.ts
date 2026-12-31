import { api } from "./api";
import type { OAuthResult } from "./oauthInbox";

const POLL_MS = 1000;
const LIMIT_MS = 5 * 60_000;

type Login = { url?: string; state?: string };
type Complete = (result: OAuthResult) => Promise<void>;

/**
 * Meldet sich in einem eigenen Fenster bei einer App an. Das Fenster geht sofort auf, sonst
 * blockiert es der Browser. `begin` liefert danach die Adresse, `complete` verarbeitet die Antwort.
 */
export async function signIn(
  begin: () => Promise<Login>,
  complete: Complete = api.completeLogin,
): Promise<boolean> {
  const popup = window.open("", "app-login", "width=520,height=720");
  try {
    const { url, state } = await begin();
    if (!url || !state || !popup) return false;
    popup.location.href = url;
    return await finishAppLogin(state, complete);
  } finally {
    popup?.close();
  }
}

/** Wait until the person has signed in to the app, then let the agent finish the login. */
async function finishAppLogin(state: string, complete: Complete): Promise<boolean> {
  const end = Date.now() + LIMIT_MS;
  while (Date.now() < end) {
    const response = await fetch(`/api/oauth/result?state=${encodeURIComponent(state)}`);
    const result = (await response.json()) as OAuthResult | null;
    if (result) {
      await complete(result);
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  return false;
}
