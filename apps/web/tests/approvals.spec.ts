import type { Page } from "@playwright/test";
import { expect, openApp, rail, send, test } from "./support/harness";

// Was der Bot verschicken will. Der Name des Werkzeugs beginnt mit dem Schlüssel der App aus catalog.json.
const MAIL = { tool: "testpost_send_mail", args: { to: "kunde@example.com", text: "Hallo Kunde" } };

// Verbindet die Mail-App, so wie es eine Person tut.
async function connectMailApp(page: Page) {
  await rail(page).getByRole("button", { name: "Apps" }).click();
  await page.getByRole("button", { name: "Verbinden", exact: true }).last().click();
  await page.getByLabel("API-Schlüssel von Testpost").fill("beliebig");
  await page.getByRole("button", { name: "Schlüssel prüfen" }).click();
  await expect(page.getByRole("button", { name: "Trennen" })).toBeVisible();
  await rail(page).getByRole("button", { name: "Chats" }).click();
}

// Die Karte im Chat, auf der man entscheidet.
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
  await expect(page.getByText("Die E-Mail ist verschickt.")).toBeVisible();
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
