import { expect, openApp, rail, test } from "./support/harness";

test("Ein hochgeladenes Dokument lässt sich lesen und wieder löschen", async ({ page }) => {
  await openApp(page);
  await rail(page).getByRole("button", { name: "Wissen" }).click();
  await page.getByRole("button", { name: "Dokumente", exact: true }).click();

  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Hochladen" }).click();
  await (await chooser).setFiles({
    name: "preisliste.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Der Tisch kostet 499 Euro."),
  });
  const row = page.getByRole("button", { name: /preisliste\.txt/ });
  await row.click();
  await expect(page.getByText("Der Tisch kostet 499 Euro.")).toBeVisible();

  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Löschen", exact: true }).click();
  await expect(page.getByText("Noch keine Dokumente")).toBeVisible();
});
