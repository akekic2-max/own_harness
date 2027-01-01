import { expect, openApp, openHistory, send, sidebar, test } from "./support/harness";

test("Eine Nachricht wird beantwortet und steht nach dem Neuladen noch da", async ({ page }) => {
  await openApp(page);
  await send(page, "Schreib mir einen Slogan");

  const answer = page.getByRole("main").getByText("Echo: Schreib mir einen Slogan");
  await expect(answer).toBeVisible();

  // Im Verlauf steht der Chat erst, wenn die Antwort fertig ist.
  await expect(sidebar(page).getByText("Echo: Schreib mir einen Slogan")).toBeVisible();

  await page.reload();
  const history = await openHistory(page);
  await history.getByRole("button", { name: "Schreib mir einen Slogan", exact: true }).click();
  await expect(answer).toBeVisible();
});

test("Der Verlauf speichert einen neuen Namen, und ein gelöschter Chat verschwindet auch links", async ({
  page,
}) => {
  await openApp(page);
  await send(page, "Schreib mir einen Slogan");
  const lastMessage = sidebar(page).getByText("Echo: Schreib mir einen Slogan");
  await expect(lastMessage).toBeVisible();

  // Ein Klick daneben schließt den Verlauf und speichert dabei.
  const chat = (await openHistory(page)).getByRole("listitem");
  await chat.hover();
  await chat.getByRole("button", { name: /umbenennen/ }).click();
  await page.getByRole("textbox", { name: "Neuer Name für den Chat" }).fill("Slogans");
  await page.getByRole("main").getByText("Echo: Schreib mir einen Slogan").click();
  await expect(chat).toBeHidden();
  await openHistory(page);
  await expect(chat.getByText("Slogans")).toBeVisible();

  page.once("dialog", (dialog) => void dialog.accept());
  await chat.hover();
  await chat.getByRole("button", { name: /löschen/ }).click();
  await expect(lastMessage).toBeHidden();
});

test("Ein Klick auf einen Bot ohne Tab öffnet seinen letzten Chat", async ({ page }) => {
  await openApp(page);
  await send(page, "Schreib mir einen Slogan");
  await expect(sidebar(page).getByText("Echo: Schreib mir einen Slogan")).toBeVisible();
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await sidebar(page).getByRole("button", { name: /^Visuals-Agent/ }).click();
  await sidebar(page).getByRole("button", { name: /^Kampagnen-Agent/ }).click();
  await expect(page.getByRole("main").getByText("Echo: Schreib mir einen Slogan")).toBeVisible();
});
