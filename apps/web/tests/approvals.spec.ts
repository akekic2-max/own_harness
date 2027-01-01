import type { Page } from "@playwright/test";
import { connectMailApp, expect, MAIL, openApp, rail, send, test } from "./support/harness";

// Verbindet die Mail-App, so wie es eine Person tut.
async function addMailApp(page: Page) {
  await rail(page).getByRole("button", { name: "Apps" }).click();
  await connectMailApp(page);
  await rail(page).getByRole("button", { name: "Chats" }).click();
}

// Hier entscheidet man: rechts in der Vorschau.
const card = (page: Page) =>
  page.getByRole("region", { name: "Kampagnen-Agent braucht deine Freigabe" });

test("Eine E-Mail geht erst nach „Erlauben“ hinaus", async ({ page, model, sentMails }) => {
  await openApp(page);
  await addMailApp(page);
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
  await addMailApp(page);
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
  await addMailApp(page);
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
  await drag(-40);
  expect(await width()).toBe(start + 40);
  await drag(160);
  expect(await width()).toBe(start - 120);

  await page.reload();
  await expect(mail).toBeVisible();
  expect(await width()).toBe(start - 120);

  await edge.dblclick();
  expect(await width()).toBe(start);
});

test("Eine E-Mail in der Vorschau lädt nichts aus dem Internet", async ({
  page,
  model,
  sentMails: _mailApp,
}) => {
  await openApp(page);
  await addMailApp(page);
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
  await page.getByRole("button", { name: "Weitere Möglichkeiten" }).click();
  await page.getByRole("button", { name: "Genauen Inhalt zeigen" }).click();
  await expect(card(page)).toContainText("https://example.com/pixel.png");
});
