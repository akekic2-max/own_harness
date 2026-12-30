import { expect, openApp, send, sidebar, tabs, test } from "./support/harness";

test("Im Gruppenchat antwortet der Bot, der mit @ angesprochen wird", async ({ page, model }) => {
  await openApp(page);
  await sidebar(page).getByRole("button", { name: "Neuer Gruppenchat" }).click();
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
