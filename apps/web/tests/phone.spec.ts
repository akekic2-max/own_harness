import type { Page } from "@playwright/test";
import {
  connectMailApp,
  expect,
  MAIL,
  openHistory,
  PHONE,
  rail,
  send,
  sidebar,
  startGroup,
  test,
} from "./support/harness";

test.use(PHONE);

// Auf dem Handy beginnt die App mit der Liste.
async function openPhone(page: Page) {
  await page.goto("/");
  await expect(sidebar(page)).toBeVisible();
}

const openBot = (page: Page, name: RegExp) => sidebar(page).getByRole("button", { name }).first().tap();
const chat = (page: Page, name: string) => page.getByRole("textbox", { name: `Nachricht an ${name}` });
const back = (page: Page) => page.getByRole("button", { name: "Zurück" }).tap();

// Die Apps eines Bots erreicht man über den Bot selbst.
async function addMailApp(page: Page) {
  await page.getByRole("button", { name: "Kampagnen-Agent bearbeiten" }).tap();
  await page.getByRole("button", { name: /^Apps/ }).tap();
  await connectMailApp(page);
  await back(page);
}

test("Von der Liste in den Chat und mit beiden Wegen zurück", async ({ page }) => {
  await openPhone(page);
  await openBot(page, /^Visuals-Agent/);
  await expect(chat(page, "Visuals-Agent")).toBeVisible();
  await expect(rail(page)).toBeHidden();
  await back(page);
  await expect(chat(page, "Visuals-Agent")).toBeHidden();

  await openBot(page, /^Kampagnen-Agent/);
  await page.getByRole("button", { name: "Kampagnen-Agent bearbeiten" }).tap();
  await expect(page.getByRole("dialog")).toBeVisible();
  // Die Zurück-Taste schließt zuerst das Fenster, dann den Chat.
  await page.goBack();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(chat(page, "Kampagnen-Agent")).toBeVisible();
  await page.goBack();
  await expect(sidebar(page)).toBeVisible();
});

test("Öffnet den letzten Chat und beginnt über den Verlauf einen neuen", async ({ page }) => {
  await openPhone(page);
  await openBot(page, /^Kampagnen-Agent/);
  await send(page, "Newsletter planen");
  await expect(page.getByRole("main").getByText("Echo: Newsletter planen")).toBeVisible();
  await back(page);
  await openBot(page, /^Kampagnen-Agent/);
  await expect(page.getByRole("main").getByText("Echo: Newsletter planen")).toBeVisible();

  const history = await openHistory(page);
  await history.getByRole("button", { name: "Neuer Chat" }).tap();
  await expect(page.getByRole("main").getByText("Echo: Newsletter planen")).toBeHidden();
});

test("Die Vorschau kommt von unten, und nach „Erlauben“ geht die E-Mail hinaus", async ({
  page,
  model,
  sentMails,
}) => {
  await openPhone(page);
  await openBot(page, /^Kampagnen-Agent/);
  await addMailApp(page);
  model.willReply(MAIL, "Die E-Mail ist verschickt.");
  await send(page, "Schreib dem Kunden");

  const tile = page.getByRole("button", { name: /Ansehen und erlauben/ });
  await tile.tap();
  const sheet = page.getByRole("dialog", { name: /^Vorschau/ });
  await expect(sheet).toContainText("kunde@example.com");

  // Hinunterziehen schließt das Blatt, entschieden ist damit nichts.
  const head = sheet.getByRole("heading", { name: /^Vorschau/ });
  // „hover“ wartet, bis das Blatt oben angekommen ist.
  await head.hover();
  const { x, y } = (await head.boundingBox())!;
  await page.mouse.down();
  await page.mouse.move(x + 20, y + 300, { steps: 5 });
  await page.mouse.up();
  await expect(sheet).toBeHidden();
  expect(await sentMails()).toEqual([]);

  await tile.tap();
  await sheet.getByRole("button", { name: "Erlauben", exact: true }).tap();
  await expect(page.getByRole("main").getByText("Die E-Mail ist verschickt.")).toBeVisible();
  await expect(sheet).toBeHidden();
  expect(await sentMails()).toEqual([MAIL.args]);
});

test("Ein weggelegtes Handy folgt der Antwort nicht, danach steht sie einmal da", async ({ page, model }) => {
  await openPhone(page);
  await openBot(page, /^Kampagnen-Agent/);
  const finish = model.pause();
  const answering = page.waitForResponse((response) => response.url().endsWith("/messages") && response.ok());
  await send(page, "Lange Aufgabe");
  const first = (await answering).request();

  // So meldet der Browser, dass der Bildschirm aus oder eine andere App offen ist.
  const show = (state: "hidden" | "visible") =>
    page.evaluate((value) => {
      Object.defineProperty(document, "visibilityState", { value, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    }, state);
  const left = page.waitForEvent("requestfailed", (request) => request === first);
  await show("hidden");
  await left;
  finish();
  await show("visible");
  await expect(page.getByRole("main").getByText("Echo: Lange Aufgabe")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Antwort stoppen" })).toBeHidden();
});

test("Unter „Freigaben“ entscheidet man direkt auf der Karte", async ({ page, model, sentMails }) => {
  await openPhone(page);
  await openBot(page, /^Kampagnen-Agent/);
  await addMailApp(page);
  model.willReply(MAIL, "Gut, ich lasse es.");
  await send(page, "Schreib dem Kunden");
  await expect(page.getByRole("button", { name: /Ansehen und erlauben/ })).toBeVisible();
  await back(page);

  await expect(sidebar(page).getByText("Warten auf dich")).toBeVisible();
  await rail(page).getByRole("button", { name: "Freigaben, Offene Freigaben: 1" }).tap();
  const card = page.getByRole("region", { name: "Kampagnen-Agent braucht deine Freigabe" });
  await expect(card).toContainText("kunde@example.com");
  await card.getByRole("button", { name: "Ansehen" }).tap();
  const sheet = page.getByRole("dialog", { name: /^Vorschau/ });
  await expect(sheet).toContainText("Hallo Kunde");
  await sheet.getByRole("button", { name: "Vorschau schließen" }).tap();

  await card.getByRole("button", { name: "Ablehnen" }).tap();
  await expect(page.getByText("Kampagnen-Agent ist fertig.")).toBeVisible();
  await expect(rail(page).getByRole("button", { name: "Freigaben", exact: true })).toBeVisible();
  expect(await sentMails()).toEqual([]);
});

test("Reißt die Verbindung beim Entscheiden ab, kommt die Karte wieder und verschickt wird nichts", async ({
  page,
  model,
  sentMails,
}) => {
  await openPhone(page);
  await openBot(page, /^Kampagnen-Agent/);
  await addMailApp(page);
  model.willReply(MAIL, "Die E-Mail ist verschickt.");
  await send(page, "Schreib dem Kunden");
  await expect(page.getByRole("button", { name: /Ansehen und erlauben/ })).toBeVisible();
  await back(page);
  await rail(page).getByRole("button", { name: "Freigaben, Offene Freigaben: 1" }).tap();

  await page.route("**/approvals/**", (route) => route.abort());
  const allow = page.getByRole("button", { name: "Erlauben", exact: true });
  await allow.tap();
  await expect(page.getByText("Kampagnen-Agent ist fertig.")).toBeHidden();
  await page.unroute("**/approvals/**");
  await expect(allow).toBeEnabled();
  expect(await sentMails()).toEqual([]);

  await allow.tap();
  await expect(page.getByText("Kampagnen-Agent ist fertig.")).toBeVisible();
  expect(await sentMails()).toEqual([MAIL.args]);
});

test("Ein Bot lässt sich stummschalten und zeigt seine Bibliothek", async ({ page }) => {
  await openPhone(page);
  await openBot(page, /^Kampagnen-Agent/);
  const edit = page.getByRole("button", { name: "Kampagnen-Agent bearbeiten" });
  await edit.tap();
  const notify = page.getByRole("switch", { name: "Mitteilungen" });
  await expect(notify).toBeChecked();
  const saved = page.waitForResponse((answer) => answer.request().method() === "PUT");
  await notify.tap();
  await saved;

  await page.reload();
  await openBot(page, /^Kampagnen-Agent/);
  await edit.tap();
  await expect(notify).toBeEnabled();
  await expect(notify).not.toBeChecked();

  await page.getByRole("button", { name: /^Bibliothek/ }).tap();
  await expect(page.getByRole("complementary", { name: "Bibliothek" })).toBeVisible();
});

test("Ein Gruppenchat lässt sich anlegen, umbenennen und löschen", async ({ page }) => {
  await openPhone(page);
  await startGroup(page);
  const dialog = page.getByRole("dialog", { name: "Neuer Gruppenchat" });
  await dialog.getByRole("checkbox", { name: /Kampagnen-Agent/ }).check();
  await dialog.getByRole("checkbox", { name: /Visuals-Agent/ }).check();
  await dialog.getByRole("textbox", { name: "Titel des Gruppenchats" }).fill("Sommeraktion");
  await dialog.getByRole("button", { name: "Erstellen" }).tap();
  await expect(chat(page, "Sommeraktion")).toBeVisible();

  await page.getByRole("button", { name: /ein-\/ausblenden/ }).tap();
  const panel = page.getByRole("complementary");
  await panel.getByRole("button", { name: /umbenennen/ }).tap();
  await panel.getByRole("textbox").fill("Herbstaktion");
  await page.keyboard.press("Enter");
  await expect(panel.getByText("Herbstaktion")).toBeVisible();

  page.on("dialog", (question) => void question.accept());
  await panel.getByRole("button", { name: /löschen/ }).tap();
  await expect(sidebar(page)).toBeVisible();
  await expect(sidebar(page).getByText("Herbstaktion")).toBeHidden();
});
