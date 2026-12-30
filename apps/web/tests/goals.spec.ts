import { expect, openApp, rail, test } from "./support/harness";

test("Aus einem Satz wird ein Ziel, das nach dem Neuladen noch da ist", async ({ page, model }) => {
  await openApp(page);
  await rail(page).getByRole("button", { name: "Ziele" }).click();
  await page.getByRole("button", { name: "Neues Ziel" }).click();
  model.willReply(
    JSON.stringify({
      questions: [],
      draft: {
        title: "Mehr Anmeldungen",
        desired_outcome: "300 Anmeldungen für den Onlinekurs",
        next_step: "Landingpage prüfen",
      },
    }),
  );
  await page.getByRole("textbox", { name: "Was soll erreicht werden?" }).fill("Mehr Leute im Onlinekurs");
  await page.getByRole("button", { name: "Weiter", exact: true }).click();
  await expect(page.getByLabel("Titel")).toHaveValue("Mehr Anmeldungen");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByRole("heading", { name: "Mehr Anmeldungen" })).toBeVisible();

  await page.reload();
  await rail(page).getByRole("button", { name: "Ziele" }).click();
  await page.getByRole("button", { name: /Mehr Anmeldungen/ }).click();
  await expect(page.getByText("300 Anmeldungen für den Onlinekurs")).toBeVisible();
});
