import { api } from "./api";
import { desktop } from "./desktop";

const POLL_MS = 1000;
const LIMIT_MS = 5 * 60_000;

/** The window in which the person signs in to an app. */
export function openLoginWindow() {
  // Die Desktop-Anwendung gibt jede Adresse an den normalen Browser weiter, dort ist man oft schon
  // angemeldet. Im Browser öffnet sich das Fenster sofort, sonst wird es als Pop-up blockiert.
  const popup = desktop() ? null : window.open("", "app-login", "width=520,height=720");
  return {
    show(url: string) {
      if (popup) popup.location.href = url;
      else window.open(url);
    },
    close: () => popup?.close(),
  };
}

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
