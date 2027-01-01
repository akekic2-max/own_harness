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
