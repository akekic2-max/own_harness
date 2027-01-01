import path from "node:path";
import { expect, test as base, type Page } from "@playwright/test";
import { MAIL_PORT, MAIL_URL } from "./addresses";
import { startBackend } from "./backend";
import { FakeModel } from "./fakeModel";
import { startPython } from "./process";
import { Tailnet } from "./tailnet";

/** Eine verschickte E-Mail, so wie die Mail-App sie sich merkt. */
type Mail = { to: string; text: string };

type Fixtures = {
  /** Ist schon ein Schlüssel hinterlegt? Ohne beginnt die App mit der Einrichtung. */
  hasModelKey: boolean;
  /** Mit Zugangscode läuft der Agent wie auf einem Server, auf dem mehrere Personen arbeiten. */
  accessCode: string;
  /** Weiß der Agent schon, wie die Person heißt? Ohne fragt die App zuerst danach. */
  hasName: boolean;
  model: FakeModel;
  /** Ein nachgestelltes Tailscale-Netz, mit dem ein Handy den Agent erreicht. */
  tailnet: Tailnet;
  backend: void;
  /** Die nachgestellte Mail-App: liefert, was wirklich verschickt wurde. */
  sentMails: () => Promise<Mail[]>;
};

/** Jeder Test bekommt einen frischen Agent und ein eigenes nachgestelltes KI-Modell. */
export const test = base.extend<Fixtures>({
  hasModelKey: [true, { option: true }],
  accessCode: ["", { option: true }],
  hasName: [true, { option: true }],

  model: async ({}, use) => {
    const model = new FakeModel();
    await model.start();
    await use(model);
    await model.stop();
  },

  tailnet: async ({}, use) => {
    const tailnet = new Tailnet();
    await tailnet.start();
    await use(tailnet);
    await tailnet.stop();
  },

  backend: [
    async ({ hasModelKey, hasName, accessCode, model: _model, tailnet }, use, info) => {
      const backend = await startBackend({ hasModelKey, hasName, accessCode, env: tailnet.env });
      await use();
      await backend.stop();
      // Ohne das Protokoll des Agents ist ein Fehler auf GitHub schwer zu verstehen.
      if (info.status !== info.expectedStatus) {
        await info.attach("agent.log", { body: backend.log(), contentType: "text/plain" });
      }
    },
    { auto: true },
  ],

  sentMails: async ({}, use) => {
    const script = path.join(__dirname, "mail_app.py");
    const app = await startPython(["python", script, String(MAIL_PORT)], `${MAIL_URL}/sent`);
    await use(async () => (await fetch(`${MAIL_URL}/sent`)).json() as Promise<Mail[]>);
    await app.stop();
  },

  // Ein Absturz im Browser fällt sonst nicht auf, wenn der Rest der Seite noch steht.
  page: async ({ page }, use) => {
    const crashes: string[] = [];
    page.on("pageerror", (error) => crashes.push(error.message));
    await use(page);
    expect(crashes, "Fehler im Browser").toEqual([]);
  },
});

export { expect };

/** Ein Handy, das man mit dem Finger bedient. */
export const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

/** Öffnet die App und wartet, bis der Chat zu sehen ist. */
export async function openApp(page: Page) {
  await page.goto("/");
  await expect(tabs(page)).toHaveCount(1);
}

/** Schreibt im offenen Chat eine Nachricht. */
export async function send(page: Page, text: string) {
  await page.getByRole("textbox", { name: /^Nachricht an/ }).fill(text);
  await page.keyboard.press("Enter");
}

/** Die offenen Tabs, ohne ihre Kreuze zum Schließen. */
export const tabs = (page: Page) =>
  page.getByRole("navigation", { name: "Geöffnete Tabs" }).locator("li > button:first-of-type");

/** Die Liste mit Bots und Gruppenchats. */
export const sidebar = (page: Page) => page.getByRole("navigation", { name: "Chats", exact: true });

/** Öffnet das Plus links oben und legt von dort einen Gruppenchat an. */
export async function startGroup(page: Page) {
  await page.getByRole("button", { name: "Neuer Bot oder Gruppenchat" }).click();
  await page.getByRole("button", { name: "Neuer Gruppenchat" }).click();
}

/**
 * Gibt dem offenen Bot die nachgestellte Mail-App. Man muss dafür schon bei den Apps sein, am Computer und auf
 * dem Handy führt ein anderer Weg dorthin.
 */
export async function connectMailApp(page: Page) {
  await page
    .getByRole("group", { name: "Testpost" })
    .getByRole("button", { name: "Verbinden", exact: true })
    .click();
  await page.getByLabel("API-Schlüssel von Testpost").fill("beliebig");
  await page.getByRole("button", { name: "Schlüssel prüfen" }).click();
  await expect(page.getByRole("button", { name: "Trennen" })).toBeVisible();
}

/** Was der Bot verschicken will. Der Name des Werkzeugs beginnt mit dem Schlüssel der App aus catalog.json. */
export const MAIL = {
  tool: "testpost_send_mail",
  args: { to: "kunde@example.com", text: "Hallo Kunde" },
};

/** Alle Chats mit dem offenen Bot. Sie stehen hinter dem Knopf „Verlauf“. */
export async function openHistory(page: Page) {
  await page.getByRole("button", { name: "Verlauf" }).click();
  return page.getByRole("group", { name: "Verlauf" });
}

/** Die Bereiche links über der Liste. */
export const rail = (page: Page) => page.getByRole("navigation", { name: "Bereiche" });
