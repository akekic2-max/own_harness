import { api } from "./api";

const POLL_MS = 1000;
const LIMIT_MS = 5 * 60_000;

/** Wait until the person has signed in to the app, then let the agent finish the login. */
export async function finishAppLogin(state: string): Promise<boolean> {
  const end = Date.now() + LIMIT_MS;
  while (Date.now() < end) {
    const response = await fetch(`/api/oauth/result?state=${encodeURIComponent(state)}`);
    const result = (await response.json()) as { state: string; code: string } | null;
    if (result) {
      await api.completeLogin(result);
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  return false;
}
