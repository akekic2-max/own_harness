import { expect, openApp, rail, sidebar, tabs, test } from "./support/harness";

test("Jeder Bereich öffnet sich aus der Leiste links", async ({ page }) => {
  await openApp(page);
  for (const [name, title] of [
    ["Wissen", "Wissen & Marke"],
    ["Ziele", "Ziele"],
    ["Freigaben", "Freigaben"],
  ]) {
    await rail(page).getByRole("button", { name }).click();
    await expect(page.getByRole("dialog", { name: title })).toBeVisible();
    await expect(tabs(page)).toHaveCount(0);
  }
  await rail(page).getByRole("button", { name: "Chats" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(tabs(page)).toHaveCount(1);
});

test("Die Sprache wechselt sofort und bleibt nach dem Neuladen", async ({ page }) => {
  await openApp(page);
  await page.getByRole("button", { name: "Einstellungen", exact: true }).click();
  await page.getByRole("button", { name: "Darstellung" }).click();
  await page.getByRole("button", { name: "Englisch" }).click();
  await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("button", { name: "New chat", exact: true })).toBeVisible();
});
