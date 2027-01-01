import { expect, openApp, send, startGroup, test } from "./support/harness";

test("Nach dem Neuladen geht die laufende Antwort weiter", async ({ page, model }) => {
  await openApp(page);
  const finish = model.pause();
  await send(page, "Lange Aufgabe");
  await expect(page.getByRole("button", { name: "Antwort stoppen" })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("main").getByText("Lange Aufgabe")).toBeVisible();
  await expect(page.getByRole("button", { name: "Antwort stoppen" })).toBeVisible();

  finish();
  await expect(page.getByRole("main").getByText("Echo: Lange Aufgabe")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Antwort stoppen" })).toBeHidden();
});

test("Wer zur App zurückkommt, sieht die Antwort nur einmal", async ({ page, model }) => {
  await openApp(page);
  const finish = model.pause();
  await send(page, "Lange Aufgabe");
  await expect(page.getByRole("button", { name: "Antwort stoppen" })).toBeVisible();

  const followed = page.waitForResponse((response) => response.url().endsWith("/answer"));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  expect((await followed).status()).toBe(200);
  finish();
  await expect(page.getByRole("main").getByText("Echo: Lange Aufgabe")).toHaveCount(1);
  await expect(page.getByRole("main").getByText("Lange Aufgabe")).toHaveCount(2);
});

test("Stopp beendet die Antwort wirklich, und der Chat ist wieder frei", async ({ page, model }) => {
  await openApp(page);
  const finish = model.pause();
  await send(page, "Lange Aufgabe");
  await page.getByRole("button", { name: "Antwort stoppen" }).click();
  await expect(page.getByRole("main").getByText("Abgebrochen")).toBeVisible();

  finish();
  await send(page, "Kurze Frage");
  await expect(page.getByRole("main").getByText("Echo: Kurze Frage")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("main").getByText("Echo: Kurze Frage")).toBeVisible();
  await expect(page.getByRole("main").getByText("Echo: Lange Aufgabe")).toBeHidden();
});

test("Auch im Gruppenchat geht die laufende Antwort nach dem Neuladen weiter", async ({ page, model }) => {
  await openApp(page);
  await startGroup(page);
  const dialog = page.getByRole("dialog", { name: "Neuer Gruppenchat" });
  await dialog.getByRole("checkbox", { name: /Kampagnen-Agent/ }).check();
  await dialog.getByRole("checkbox", { name: /Visuals-Agent/ }).check();
  await dialog.getByRole("textbox", { name: "Titel des Gruppenchats" }).fill("Sommeraktion");
  await dialog.getByRole("button", { name: "Erstellen" }).click();
  // Bis der Gruppenchat offen ist, ginge die Nachricht noch an den Bot von vorher.
  await expect(page.getByRole("textbox", { name: "Nachricht an Sommeraktion" })).toBeVisible();

  model.willReply("Ich male eine Sonne.");
  const finish = model.pause();
  await send(page, "@Visuals-Agent Was zeigst du?");
  await expect(page.getByRole("button", { name: "Antwort stoppen" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Antwort stoppen" })).toBeVisible();
  finish();
  await expect(page.getByRole("main").getByText("Ich male eine Sonne.")).toHaveCount(1);
});
