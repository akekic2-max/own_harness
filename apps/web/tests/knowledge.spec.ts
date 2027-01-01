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
  const row = page.getByRole("button", { name: /preisliste/ });
  await row.click();
  await expect(page.getByText("Der Tisch kostet 499 Euro.")).toBeVisible();

  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Löschen", exact: true }).click();
  await expect(page.getByText("Noch keine Dokumente")).toBeVisible();
});

test("Eine Regel lässt sich anlegen und einzeln ändern", async ({ page }) => {
  await openApp(page);
  await rail(page).getByRole("button", { name: "Wissen" }).click();
  await page.getByRole("button", { name: "Regeln", exact: true }).click();

  const write = async (rule: string) => {
    await page.getByRole("textbox", { name: "Regel" }).fill(rule);
    await page.getByRole("textbox", { name: "Regel" }).press("Enter");
    await expect(page.getByRole("listitem").filter({ hasText: rule })).toBeVisible();
  };
  await page.getByRole("button", { name: /Neue Regel|Erste Regel schreiben/ }).first().click();
  await write("Kunden immer duzen.");
  await page.getByRole("button", { name: /: Kunden immer duzen/ }).click();
  await write("Kunden immer siezen.");
  await expect(page.getByText("Kunden immer duzen.")).toHaveCount(0);
});
