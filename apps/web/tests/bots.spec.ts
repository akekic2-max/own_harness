import { expect, openApp, sidebar, tabs, test } from "./support/harness";

test("Ein gelöschter Bot verschwindet samt Tab und kommt nicht zurück", async ({ page }) => {
  await openApp(page);
  const bot = sidebar(page).getByRole("button", { name: /^Visuals-Agent/ });
  const remove = sidebar(page).getByRole("button", { name: "Agent Visuals-Agent löschen" });
  await page.getByRole("button", { name: "Neuer Chat", exact: true }).click();
  await bot.click();
  await expect(tabs(page)).toHaveText(["Kampagnen-Agent", "Visuals-Agent"]);

  // Wer bei der Rückfrage abbricht, behält den Bot.
  page.once("dialog", (dialog) => void dialog.dismiss());
  await bot.hover();
  await remove.click();
  await expect(bot).toBeVisible();

  page.once("dialog", (dialog) => void dialog.accept());
  await bot.hover();
  await remove.click();
  await expect(bot).toHaveCount(0);
  await expect(tabs(page)).toHaveText(["Kampagnen-Agent"]);

  await page.reload();
  await expect(sidebar(page).getByRole("button", { name: /^Kampagnen-Agent/ })).toBeVisible();
  await expect(bot).toHaveCount(0);
});

test("Ein neuer Name gilt nach „Speichern“ überall", async ({ page }) => {
  await openApp(page);
  await page.getByRole("navigation", { name: "Geöffnete Tabs" }).getByRole("button", { name: "Agent Kampagnen-Agent bearbeiten" }).click();
  const bot = page.getByRole("dialog");
  // Der Titel gehört bei einem mitgelieferten Bot zu seiner Vorlage.
  await expect(bot.getByLabel("Titel")).toBeDisabled();
  await bot.getByLabel("Name").fill("Mia");
  await bot.getByRole("button", { name: "Speichern" }).click();
  await expect(bot.getByText("Gespeichert.")).toBeVisible();

  await page.reload();
  await expect(page.getByRole("textbox", { name: /Mia/ })).toBeVisible();
});
