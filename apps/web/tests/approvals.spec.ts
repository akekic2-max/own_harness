import type { Page } from "@playwright/test";
import { expect, openApp, rail, send, test } from "./support/harness";

// Was der Bot verschicken will. Der Name des Werkzeugs beginnt mit dem Schlüssel der App aus catalog.json.
const MAIL = { tool: "testpost_send_mail", args: { to: "kunde@example.com", text: "Hallo Kunde" } };

// Verbindet die Mail-App, so wie es eine Person tut.
async function connectMailApp(page: Page) {
  await rail(page).getByRole("button", { name: "Apps" }).click();
  await page
    .getByRole("group", { name: "Testpost" })
    .getByRole("button", { name: "Verbinden", exact: true })
    .click();
  await page.getByLabel("API-Schlüssel von Testpost").fill("beliebig");
  await page.getByRole("button", { name: "Schlüssel prüfen" }).click();
  await expect(page.getByRole("button", { name: "Trennen" })).toBeVisible();
  await rail(page).getByRole("button", { name: "Chats" }).click();
}

// Hier entscheidet man: rechts in der Vorschau, auf dem Handy auf der Karte im Chat.
const card = (page: Page) =>
  page.getByRole("region", { name: "Kampagnen-Agent braucht deine Freigabe" });

test("Eine E-Mail geht erst nach „Erlauben“ hinaus", async ({ page, model, sentMails }) => {
  await openApp(page);
  await connectMailApp(page);
  model.willReply(MAIL, "Die E-Mail ist verschickt.");
  await send(page, "Schreib dem Kunden");

  await expect(card(page)).toContainText("kunde@example.com");
  expect(await sentMails()).toEqual([]);

  await card(page).getByRole("button", { name: "Erlauben" }).click();
  await expect(page.getByRole("main").getByText("Die E-Mail ist verschickt.")).toBeVisible();
  expect(await sentMails()).toEqual([MAIL.args]);
});

test("Eine im Bereich „Freigaben“ abgelehnte E-Mail wird nie verschickt", async ({
  page,
  model,
  sentMails,
}) => {
  await openApp(page);
  await connectMailApp(page);
  model.willReply(MAIL, "Gut, ich lasse es.");
  await send(page, "Schreib dem Kunden");

  await rail(page).getByRole("button", { name: "Freigaben, Offene Freigaben: 1" }).click();
  const approvals = page.getByRole("dialog", { name: "Freigaben" });
  await approvals.getByRole("button", { name: "Ablehnen" }).click();
  await expect(approvals.getByText("Kampagnen-Agent ist fertig.")).toBeVisible();
  await approvals.getByRole("button", { name: "Zum Chat" }).click();

  await expect(page.getByRole("main").getByText("Gut, ich lasse es.")).toBeVisible();
  await expect(rail(page).getByRole("button", { name: "Freigaben", exact: true })).toBeVisible();
  expect(await sentMails()).toEqual([]);
});

test("Die Vorschau wird mit der Maus breiter und behält ihre Breite", async ({
  page,
  model,
  sentMails: _mailApp,
}) => {
  await openApp(page);
  await connectMailApp(page);
  // Die Maus fährt beim Ziehen über eine gestaltete E-Mail. Die darf ihr die Bewegung nicht wegnehmen.
  model.willReply({ tool: MAIL.tool, args: { to: "kunde@example.com", text: "<h1>Hallo Kunde</h1>" } });
  await send(page, "Schreib dem Kunden");
  const mail = page.frameLocator("iframe").getByRole("heading", { name: "Hallo Kunde" });
  await expect(mail).toBeVisible();

  const preview = page.getByRole("complementary", { name: /^Vorschau/ });
  const width = async () => Math.round((await preview.boundingBox())!.width);
  const edge = page.getByRole("separator", { name: "Breite ändern" });
  const drag = async (by: number) => {
    const { x, y, width, height } = (await edge.boundingBox())!;
    await page.mouse.move(x + width / 2, y + height / 2);
    await page.mouse.down();
    await page.mouse.move(x + width / 2 + by, y + height / 2, { steps: 5 });
    await page.mouse.up();
  };
  const start = await width();
  await drag(-100);
  expect(await width()).toBe(start + 100);
  await drag(160);
  expect(await width()).toBe(start - 60);

  await page.reload();
  await expect(mail).toBeVisible();
  expect(await width()).toBe(start - 60);

  await edge.dblclick();
  expect(await width()).toBe(start);
});

test("Eine E-Mail in der Vorschau lädt nichts aus dem Internet", async ({
  page,
  model,
  sentMails: _mailApp,
}) => {
  await openApp(page);
  await connectMailApp(page);
  // Was hier ankommt, hätte den Browser verlassen.
  const outgoing: string[] = [];
  await page.route("https://example.com/**", async (route) => {
    outgoing.push(route.request().url());
    await route.abort();
  });
  const text =
    '<base target="_self"><link rel="preconnect" href="https://example.com"><h1>Angebot</h1>' +
    '<img src="https://example.com/pixel.png"><a target="_self" href="https://example.com/ziel">Zum Shop</a>' +
    '<iframe srcdoc="<p>innen</p>"></iframe><script>document.title="x"</script>';
  model.willReply({ tool: MAIL.tool, args: { to: "kunde@example.com", text } });
  await send(page, "Schreib dem Kunden");

  await expect(page.frameLocator("iframe").getByRole("heading", { name: "Angebot" })).toBeVisible();
  const frame = page.frameLocator("iframe");
  await expect(frame.locator("link, base, iframe, script")).toHaveCount(0);
  // Auch ein Klick auf einen Link führt nicht hinaus.
  await frame.getByRole("link", { name: "Zum Shop" }).click();
  await expect(frame.getByRole("heading", { name: "Angebot" })).toBeVisible();
  expect(outgoing).toEqual([]);
  // Was die Gestaltung nicht zeigt, steht im genauen Inhalt.
  await card(page).getByRole("button", { name: "Genauer Inhalt" }).click();
  await expect(card(page)).toContainText("https://example.com/pixel.png");
});
