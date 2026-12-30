import { expect, openApp, send, sidebar, tabs, test } from "./support/harness";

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
  await expect(sidebar(page).getByRole("button", { name: "Zweiter Chat", exact: true })).toBeVisible();
});

test("Wer gleich nach dem Senden einen neuen Tab öffnet, findet den Chat im alten Tab", async ({ page }) => {
  await openApp(page);
  // Der Agent legt den Chat erst an, wenn der neue Tab schon offen ist.
  let createChat = () => {};
  const switched = new Promise<void>((resolve) => (createChat = resolve));
  await page.route("**/api/agents/*/chats", async (route) => {
    if (route.request().method() === "POST") await switched;
    await route.continue();
  });
  await send(page, "Schnell weg");
  await page.getByRole("button", { name: "Neuer Chat", exact: true }).click();
  await expect(tabs(page)).toHaveCount(2);
  createChat();

  await expect(tabs(page)).toHaveText(["Schnell weg", "Neuer Chat"]);
  await expect(page.getByRole("main").getByText("Echo: Schnell weg")).toHaveCount(0);
  await tabs(page).first().click();
  await expect(page.getByRole("main").getByText("Echo: Schnell weg")).toBeVisible();
});
