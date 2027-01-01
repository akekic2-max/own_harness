import path from "node:path";
import type { Browser, Page } from "@playwright/test";
import { TAILNET_URL } from "./support/addresses";
import { expect, test } from "./support/harness";
import { call, openAs } from "./support/people";

const ADMIN = "admin-code";
const PAGE = "https://akekic2-max.github.io/own_harness/einladung/";
// Die Seite nimmt nur Adressen aus einem Tailscale-Netz an, das nachgestellte heißt aber „localhost“.
const SERVER = "https://nordhang.tail1234.ts.net:8443";
const SHARE = "https://login.tailscale.com/admin/invite/abc123";

// Das Zertifikat des nachgestellten Netzes hat niemand beglaubigt, das von Tailscale schon.
test.use({ accessCode: ADMIN, ignoreHTTPSErrors: true });

/** Öffnet die öffentliche Seite so, wie sie im Ordner apps/invite liegt. */
async function openInvitePage(browser: Browser, link: string): Promise<Page> {
  const page = await (await browser.newContext({ locale: "de-DE" })).newPage();
  await page.route(`${PAGE}**`, (route) => {
    const file = new URL(route.request().url()).pathname.split("/").pop() || "index.html";
    return route.fulfill({ path: path.join(__dirname, "../../invite", file) });
  });
  await page.goto(link);
  return page;
}

/** Öffnet das Fenster der App, so wie es der Befehl von der Seite tut. */
async function openApp(browser: Browser, address: string): Promise<Page> {
  const page = await (await browser.newContext({ locale: "de-DE", ignoreHTTPSErrors: true })).newPage();
  await page.addInitScript(() =>
    window.addEventListener("DOMContentLoaded", () =>
      document.documentElement.toggleAttribute("data-app-window", true),
    ),
  );
  await page.goto(address);
  return page;
}

test("Ein Link führt von der Einladung über die Seite bis in den eigenen Workspace", async ({
  browser,
  tailnet,
}) => {
  tailnet.openServer();
  await call(ADMIN, "PUT", "/setup/finished");
  const admin = await openAs(browser, ADMIN);
  await admin.getByRole("button", { name: /Workspace wechseln$/ }).click();
  await admin.getByRole("button", { name: "Person einladen" }).click();
  await admin.getByLabel("Link von Tailscale").fill(SHARE);
  await admin.getByRole("button", { name: "Speichern" }).click();
  await expect(admin.getByText("Zugang über Tailscale ist eingerichtet")).toBeVisible();
  await admin.getByLabel("Name", { exact: true }).fill("Mia");
  await admin.getByRole("button", { name: "Einladen", exact: true }).click();
  await expect(admin.getByText("eingeladen", { exact: true })).toBeVisible();
  const link = (await admin.locator("pre").innerText()).replace(
    encodeURIComponent(TAILNET_URL),
    encodeURIComponent(SERVER),
  );

  const page = await openInvitePage(browser, link);
  await expect(page.getByRole("heading", { name: "Du bist eingeladen" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Zugang annehmen" })).toHaveAttribute("href", SHARE);
  await page.getByRole("button", { name: "Windows" }).click();
  const command = await page.locator("#command").innerText();
  const address = /HARNESS_SERVER='([^']+)'; powershell /.exec(command)![1].replace(SERVER, TAILNET_URL);

  const app = await openApp(browser, address);
  await expect(app.getByRole("heading", { name: "Willkommen in deinem Workspace, Mia" })).toBeVisible();

  // Das Symbol öffnet die App jedes Mal mit demselben Link. Ab jetzt führt er gleich in den Workspace.
  const code = await app.evaluate(() => JSON.parse(localStorage.getItem("connection")!).code as string);
  await call(code, "POST", "/agents", {
    name: "Texter",
    tagline: "Schreibt Texte",
    color: "#2563eb",
    instructions: "Du schreibst kurze Texte.",
  });
  await app.reload();
  await expect(app.getByRole("textbox", { name: "Nachricht an Texter" })).toBeVisible();
  await expect(app.getByRole("button", { name: /^Mia, Auf dem Server/ })).toBeVisible();
});

test("Aus einem gefälschten Link macht die Seite keinen Befehl", async ({ browser }) => {
  const code = "inv_abcdefghijklmnopqrstuvwx";
  const links: Record<string, string>[] = [
    { server: "https://example.com", code },
    { server: `${SERVER}'; rm -rf ~; '`, code },
    { server: SERVER, code: `${code}'; calc; '` },
    { server: SERVER, code, tailscale: "javascript:alert(1)" },
  ];
  for (const parts of links) {
    const page = await openInvitePage(browser, `${PAGE}#${new URLSearchParams(parts)}`);
    await expect(page.getByRole("heading", { name: "Dieser Link ist unvollständig" })).toBeVisible();
    await expect(page.locator("#command")).toBeEmpty();
    await page.context().close();
  }
});

test("Ein schon benutzter Link erklärt, was zu tun ist", async ({ browser, tailnet }) => {
  tailnet.openServer();
  const app = await openApp(browser, `${TAILNET_URL}/#einladung=inv_gibtesnicht`);
  await expect(app.getByRole("heading", { name: "Mit dem Server verbinden" })).toBeVisible();
  await expect(app.getByText("Diese Einladung ist abgelaufen oder schon benutzt.")).toBeVisible();

  // Mit einem Zugangscode geht es trotzdem weiter, auch beim nächsten Öffnen.
  await app.getByLabel("Dein Zugangscode").fill(ADMIN);
  await app.getByRole("button", { name: "Verbinden", exact: true }).click();
  await expect(app.getByRole("textbox", { name: /^Nachricht an/ })).toBeVisible();
  await app.reload();
  await expect(app.getByRole("textbox", { name: /^Nachricht an/ })).toBeVisible();
});

test("Ein weiterer eigener PC braucht nur die Adresse und den kurzen Code", async ({ browser, tailnet }) => {
  tailnet.openServer();
  const app = await openApp(browser, TAILNET_URL);
  await expect(app.getByRole("heading", { name: "Mit dem Server verbinden" })).toBeVisible();
  await expect(app.getByRole("alert").filter({ hasText: /\S/ })).toHaveCount(0);

  // So kommt der Code zustande, wenn man ihn am Gerät mit den Bots unter „Geräte“ anzeigt.
  const { code } = await call<{ code: string }>(ADMIN, "POST", "/pcs/code");
  expect(code).toMatch(/^\d{6}$/);
  await app.getByLabel("Dein Zugangscode").fill(code);
  await app.getByRole("button", { name: "Verbinden", exact: true }).click();
  await expect(app.getByRole("textbox", { name: /^Nachricht an/ })).toBeVisible();
});
