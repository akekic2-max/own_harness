import type { Page } from "@playwright/test";
import { expect, openApp, openHistory, send, sidebar, startGroup, tabs, test } from "./support/harness";

test("Ein Bot arbeitet weiter, während man in einem anderen Tab schreibt", async ({ page, model }) => {
  await openApp(page);
  const finish = model.pause();
  await send(page, "Lange Aufgabe");
  await expect(page.getByRole("main").getByText("Lange Aufgabe")).toBeVisible();

  await page.getByRole("button", { name: "Neuer Chat", exact: true }).click();
  await expect(tabs(page)).toHaveCount(2);
  const input = page.getByRole("textbox", { name: "Nachricht an Kampagnen-Agent" });
  await input.fill("Angefangene Nachricht");

  // Die Antwort kommt an, während der andere Tab offen ist. Ist sie fertig, trägt der Tab ihren Titel.
  finish();
  await expect(tabs(page)).toHaveText(["Lange Aufgabe", "Neuer Chat"]);
  await expect(input).toHaveValue("Angefangene Nachricht");

  await tabs(page).first().click();
  await expect(input).toHaveValue("");
  await expect(page.getByRole("main").getByText("Echo: Lange Aufgabe")).toBeVisible();

  await tabs(page).last().click();
  await expect(input).toHaveValue("Angefangene Nachricht");
});

test("Tabs sind nach dem Neuladen wieder da, und Schließen löscht den Chat nicht", async ({ page }) => {
  await openApp(page);
  await send(page, "Erster Chat");
  await expect(page.getByRole("main").getByText("Echo: Erster Chat")).toBeVisible();
  await page.getByRole("button", { name: "Neuer Chat", exact: true }).click();
  await send(page, "Zweiter Chat");
  await expect(tabs(page)).toHaveText(["Erster Chat", "Zweiter Chat"]);

  await page.reload();
  await expect(tabs(page)).toHaveText(["Erster Chat", "Zweiter Chat"]);
  await expect(page.getByRole("main").getByText("Echo: Zweiter Chat")).toBeVisible();

  await tabs(page).last().hover();
  await page.getByRole("button", { name: "Tab „Kampagnen-Agent: Zweiter Chat“ schließen" }).click();
  await expect(tabs(page)).toHaveText(["Kampagnen-Agent"]);
  await expect(page.getByRole("main").getByText("Echo: Erster Chat")).toBeVisible();
  const history = await openHistory(page);
  await expect(history.getByRole("button", { name: "Zweiter Chat", exact: true })).toBeVisible();
});

test.describe("Wer gleich nach dem Senden wechselt, findet den Chat im alten Tab", () => {
  // Der Agent legt den Chat erst an, wenn der Test es erlaubt. So ist der Wechsel immer schneller.
  async function holdNewChats(page: Page) {
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/api/agents/*/chats", async (route) => {
      if (route.request().method() === "POST") await released;
      await route.continue();
    });
    return release;
  }
  const answer = (page: Page) => page.getByRole("main").getByText("Echo: Schnell weg");

  test("aus einem neuen Tab", async ({ page }) => {
    await openApp(page);
    const createChat = await holdNewChats(page);
    await send(page, "Schnell weg");
    await page.getByRole("button", { name: "Neuer Chat", exact: true }).click();
    await expect(tabs(page)).toHaveCount(2);
    createChat();

    await expect(tabs(page)).toHaveText(["Schnell weg", "Neuer Chat"]);
    await expect(answer(page)).toHaveCount(0);
    await tabs(page).first().click();
    await expect(answer(page)).toBeVisible();
  });

  test("auch wenn man schon zurück ist, bevor es den Chat gibt", async ({ page }) => {
    await openApp(page);
    const createChat = await holdNewChats(page);
    await send(page, "Schnell weg");
    await page.getByRole("button", { name: "Neuer Chat", exact: true }).click();
    await expect(tabs(page)).toHaveCount(2);
    await tabs(page).first().click();
    createChat();

    await expect(answer(page)).toBeVisible();
    await expect(tabs(page)).toHaveText(["Schnell weg", "Neuer Chat"]);
  });

  test("aus dem Tab eines Gruppenchats", async ({ page }) => {
    await openApp(page);
    await startGroup(page);
    const dialog = page.getByRole("dialog", { name: "Neuer Gruppenchat" });
    await dialog.getByRole("checkbox", { name: /Kampagnen-Agent/ }).check();
    await dialog.getByRole("checkbox", { name: /Visuals-Agent/ }).check();
    await dialog.getByRole("textbox", { name: "Titel des Gruppenchats" }).fill("Team");
    await dialog.getByRole("button", { name: "Erstellen" }).click();
    await page.getByRole("button", { name: "Neuer Chat", exact: true }).click();
    await expect(tabs(page)).toHaveText(["Team", "Kampagnen-Agent"]);

    const createChat = await holdNewChats(page);
    await send(page, "Schnell weg");
    await tabs(page).first().click();
    await expect(page.getByRole("textbox", { name: "Nachricht an Team" })).toBeVisible();
    createChat();

    // Die Liste links nennt die Antwort, auch wenn gerade ein anderer Chat offen ist.
    await expect(sidebar(page).getByText("Echo: Schnell weg")).toBeVisible();
    await tabs(page).last().click();
    await expect(answer(page)).toBeVisible();
  });
});

test("Der Name des Bots steht nur im Tab, daneben öffnen Knöpfe sein Fenster und den Verlauf", async ({ page }) => {
  await openApp(page);
  await send(page, "Schreib mir einen Slogan");
  const chat = page.getByRole("main");
  await expect(chat.getByText("Echo: Schreib mir einen Slogan")).toBeVisible();
  await expect(chat.getByText("Kampagnen-Agent")).toBeHidden();

  const bar = page.getByRole("navigation", { name: "Geöffnete Tabs" });
  await bar.getByRole("button", { name: "Verlauf" }).click();
  await expect(bar.getByRole("group", { name: "Verlauf" }).getByText("Schreib mir einen Slogan")).toBeVisible();
  await page.keyboard.press("Escape");
  await bar.getByRole("button", { name: "Agent Kampagnen-Agent bearbeiten" }).click();
  await expect(page.getByRole("dialog", { name: "Agent bearbeiten" })).toBeVisible();
});
