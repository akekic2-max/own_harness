import { expect, openApp, send, sidebar, startGroup, tabs, test } from "./support/harness";

test("Im Gruppenchat antwortet der Bot, der mit @ angesprochen wird", async ({ page, model }) => {
  await openApp(page);
  await startGroup(page);
  const dialog = page.getByRole("dialog", { name: "Neuer Gruppenchat" });
  await dialog.getByRole("checkbox", { name: /Kampagnen-Agent/ }).check();
  await expect(dialog.getByRole("button", { name: "Erstellen" })).toBeDisabled();
  await dialog.getByRole("checkbox", { name: /Visuals-Agent/ }).check();
  await dialog.getByRole("textbox", { name: "Titel des Gruppenchats" }).fill("Sommeraktion");
  await dialog.getByRole("button", { name: "Erstellen" }).click();
  await expect(tabs(page)).toHaveText(["Sommeraktion"]);

  model.willReply("Ich male eine Sonne.");
  await send(page, "@Visuals-Agent Was zeigst du auf dem Plakat?");
  await expect(page.getByRole("main").getByText("Ich male eine Sonne.")).toBeVisible();
  await expect(sidebar(page).getByText("Visuals-Agent: Ich male eine Sonne.")).toBeVisible();
});

test.describe("Auf dem Handy", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("liegen die Bots der Gruppe über dem Chat, statt ihn schmal zu machen", async ({ page }) => {
    await openApp(page);
    await page.getByRole("button", { name: "Menü öffnen" }).tap();
    await startGroup(page);
    const dialog = page.getByRole("dialog", { name: "Neuer Gruppenchat" });
    await dialog.getByRole("checkbox", { name: /Kampagnen-Agent/ }).check();
    await dialog.getByRole("checkbox", { name: /Visuals-Agent/ }).check();
    await dialog.getByRole("button", { name: "Erstellen" }).tap();

    await page.getByRole("button", { name: /ein-\/ausblenden/ }).tap();
    await expect(page.getByRole("complementary")).toBeVisible();
    expect((await page.getByRole("main").boundingBox())!.width).toBe(390);
  });
});
