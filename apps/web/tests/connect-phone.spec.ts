import type { Page } from "@playwright/test";
import { BACKEND_URL, TAILNET_URL } from "./support/addresses";
import { expect, openApp, PHONE, send, sidebar, test } from "./support/harness";

// Das Zertifikat des nachgestellten Netzes hat niemand beglaubigt, das von Tailscale schon.
test.use({ ignoreHTTPSErrors: true, permissions: ["clipboard-read", "clipboard-write"] });

const copied = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

/** Verbindet am Computer das Handy und liefert den Link aus dem QR-Code. */
async function connectPhone(page: Page) {
  await openApp(page);
  await page.getByRole("button", { name: "Einstellungen", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Einstellungen" });
  await settings.getByRole("button", { name: "Handy", exact: true }).click();
  await settings.getByRole("button", { name: "Handy verbinden" }).click();
  await expect(settings.getByRole("img", { name: "QR-Code für das Handy" })).toBeVisible();
  await settings.getByRole("button", { name: "Link kopieren" }).click();
  return copied(page);
}

test("Der QR-Code bringt das Handy zu den Bots, ein neuer Zugangscode sperrt es wieder aus", async ({
  page,
  browser,
}) => {
  const link = await connectPhone(page);
  expect(link).toContain(`${TAILNET_URL}/#code=`);

  const phone = await (await browser.newContext({ ...PHONE, ignoreHTTPSErrors: true })).newPage();
  await phone.goto(link);
  await sidebar(phone).getByRole("button", { name: /^Kampagnen-Agent/ }).first().tap();
  await send(phone, "Hallo vom Handy");
  await expect(phone.getByRole("main").getByText("Echo: Hallo vom Handy")).toBeVisible();
  // Der Code bleibt nicht in der Adresszeile stehen.
  expect(phone.url()).toBe(`${TAILNET_URL}/`);

  await page.getByRole("button", { name: "Neuer Zugangscode" }).click();
  await expect(async () => {
    await page.getByRole("button", { name: "Link kopieren" }).click();
    expect(await copied(page)).not.toBe(link);
  }).toPass();
  await phone.reload();
  await expect(phone.getByRole("heading", { name: "Handy verbinden" })).toBeVisible();
  await expect(phone.getByRole("alert").filter({ hasText: /\S/ })).toBeVisible();

  // Den neuen Code kann man auch eintippen, etwa in der App auf dem Home-Bildschirm.
  await page.getByRole("button", { name: "Zugangscode kopieren" }).click();
  await phone.getByLabel("Dein Zugangscode").fill(await copied(page));
  await phone.getByRole("button", { name: "Verbinden", exact: true }).tap();
  await expect(sidebar(phone)).toBeVisible();
  await phone.context().close();
});

test("Ohne Zugangscode sieht im Tailscale-Netz niemand etwas", async ({ page, request }) => {
  await connectPhone(page);
  expect((await request.get(`${TAILNET_URL}/api/agents`)).status()).toBe(401);
});

test("Ein kurzer Ausfall kostet weder den Zugangscode noch die Verbindung", async ({ page, browser }) => {
  const link = await connectPhone(page);
  const phone = await (await browser.newContext({ ...PHONE, ignoreHTTPSErrors: true })).newPage();
  await phone.route("**/api/**", (route) => route.abort());
  await phone.goto(link);
  await expect(phone.getByRole("heading", { name: "Dein Agent antwortet gerade nicht" })).toBeVisible();
  // Startet der Agent nur neu, antwortet Tailscale an seiner Stelle.
  await phone.unroute("**/api/**");
  await phone.route("**/api/**", (route) => route.fulfill({ status: 502, body: "" }));
  const answer = phone.waitForResponse((response) => response.status() === 502);
  await phone.reload();
  await answer;
  await expect(phone.getByRole("heading", { name: "Dein Agent antwortet gerade nicht" })).toBeVisible();
  await phone.unroute("**/api/**");
  await phone.reload();
  await expect(sidebar(phone)).toBeVisible();
  await phone.context().close();
});

test.describe("Auf einem Server", () => {
  test.use({ accessCode: "erster-code" });

  test("Ein neuer Zugangscode sperrt alle anderen Geräte aus, nur dieser Computer bleibt drin", async ({
    page,
    request,
  }) => {
    const status = async (code: string) =>
      (await request.get(`${BACKEND_URL}/api/agents`, { headers: { Authorization: `Bearer ${code}` } })).status();

    await page.goto("/");
    await page.getByRole("button", { name: "Los geht’s" }).click();
    await page.getByRole("button", { name: /^Auf einem Server/ }).click();
    await page.getByLabel("Adresse").fill(BACKEND_URL);
    await page.getByLabel("Zugangscode").fill("erster-code");
    await page.getByRole("button", { name: "Verbinden", exact: true }).click();
    await page.getByRole("button", { name: "Einstellungen", exact: true }).click();
    const settings = page.getByRole("dialog", { name: "Einstellungen" });
    await settings.getByRole("button", { name: "Handy", exact: true }).click();

    expect(await status("erster-code")).toBe(200);
    // Reißt die Verbindung gleich danach ab, darf der neue Code nicht verloren gehen.
    await page.route("**/api/setup", (route) => route.abort());
    await settings.getByRole("button", { name: "Neuer Zugangscode" }).click();
    await expect.poll(() => status("erster-code")).toBe(401);
    await expect(settings.getByRole("alert")).toBeVisible();
    await page.unroute("**/api/setup");
    await settings.getByRole("button", { name: "Zugangscode kopieren" }).click();
    expect(await status(await copied(page))).toBe(200);
    await page.reload();
    await expect(sidebar(page)).toBeVisible();

    // Der Schlüssel für Bilder und Downloads gehört jetzt auch zum neuen Code.
    const code = await copied(page);
    const setup = await request.get(`${BACKEND_URL}/api/setup`, { headers: { Authorization: `Bearer ${code}` } });
    const { file_token } = (await setup.json()) as { file_token: string };
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).toContain(file_token);
  });
});
