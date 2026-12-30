import { expect, openApp, rail, sidebar, tabs, test } from "./support/harness";

test("Die Symbolleiste nennt jeden Bereich beim Drüberfahren und öffnet ihn", async ({ page }) => {
  await openApp(page);
  for (const [name, title] of [
    ["Wissen", "Wissen & Marke"],
    ["Ziele", "Ziele"],
    ["Freigaben", "Freigaben"],
  ]) {
    const button = rail(page).getByRole("button", { name });
    const label = button.getByText(name, { exact: true });
    await expect(label).toHaveCSS("opacity", "0");
    await button.hover();
    await expect(label).toHaveCSS("opacity", "1");

    await button.click();
    await expect(page.getByRole("dialog", { name: title })).toBeVisible();
    await expect(tabs(page)).toHaveCount(0);
  }
  await rail(page).getByRole("button", { name: "Chats" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(tabs(page)).toHaveCount(1);
});

test("Die Sprache wechselt sofort und bleibt nach dem Neuladen", async ({ page }) => {
  await openApp(page);
  await rail(page).getByRole("button", { name: "Einstellungen", exact: true }).click();
  await page.getByRole("button", { name: "Darstellung" }).click();
  await page.getByRole("button", { name: "Englisch" }).click();
  await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("button", { name: "New chat", exact: true })).toBeVisible();
});

test.describe("Auf dem Handy", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("öffnet das Menü einen anderen Bot und macht danach den Chat frei", async ({ page }) => {
    await openApp(page);
    await expect(sidebar(page)).toBeHidden();
    await page.getByRole("button", { name: "Menü öffnen" }).tap();
    await sidebar(page).getByRole("button", { name: /^Visuals-Agent/ }).tap();

    await expect(sidebar(page)).toBeHidden();
    await expect(page.getByRole("textbox", { name: "Nachricht an Visuals-Agent" })).toBeVisible();
  });
});
