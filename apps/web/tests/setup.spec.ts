import { MODEL_KEY } from "./support/fakeModel";
import { expect, openApp, send, sidebar, tabs, test } from "./support/harness";

test.describe("Erster Start", () => {
  test.use({ hasModelKey: false });

  test("führt von der Begrüßung bis zur ersten Aufgabe des eigenen Bots", async ({ page, model }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Los geht’s" }).click();
    await page.getByRole("button", { name: "Verbinden", exact: true }).click();

    // Ein falscher Schlüssel wird abgelehnt, danach kann man es gleich noch einmal versuchen.
    const key = page.getByLabel("API-Schlüssel von OpenCode");
    await key.fill("falsch");
    await page.getByRole("button", { name: "Schlüssel prüfen" }).click();
    await expect(page.getByText("Dieser Schlüssel wurde abgelehnt.")).toBeVisible();
    await key.fill(MODEL_KEY);
    await page.getByRole("button", { name: "Schlüssel prüfen" }).click();
    await page.getByRole("button", { name: "Testen und weiter" }).click();

    await page.getByRole("button", { name: "Bot anlegen" }).click();
    model.willReply(
      JSON.stringify({ questions: ["Welche Themen sollen vorkommen?"] }),
      JSON.stringify({
        name: "Newsletter-Bot",
        tagline: "Schreibt den Newsletter",
        tagline_en: "Writes the newsletter",
        instructions: "# Newsletter-Bot\n\nDu bist für den Newsletter zuständig.",
      }),
    );
    await page
      .getByRole("textbox", { name: "Was soll der Bot für dich tun?" })
      .fill("Er schreibt jede Woche unseren Newsletter.");
    await page.getByRole("button", { name: "Weiter", exact: true }).click();
    await page.getByRole("textbox", { name: "Welche Themen sollen vorkommen?" }).fill("Neue Produkte");
    await page.getByRole("button", { name: "Entwurf erstellen" }).click();
    await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("Newsletter-Bot");
    await expect(page.getByText("Du bist für den Newsletter zuständig.")).toBeVisible();
    await page.getByRole("button", { name: "Bot erstellen" }).click();

    await page.getByRole("button", { name: "Fertig", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Newsletter-Bot ist bereit." })).toBeVisible();
    await page.getByRole("button", { name: "Erste Aufgabe geben" }).click();

    await send(page, "Hallo neuer Bot");
    await expect(page.getByRole("main").getByText("Echo: Hallo neuer Bot")).toBeVisible();
    await expect(tabs(page)).toHaveText(["Newsletter-Bot"]);

    // Die Einrichtung kommt nur einmal, auch in einem Browser, der die App noch nicht kennt.
    await page.evaluate(() => localStorage.clear());
    await openApp(page);
    await expect(sidebar(page).getByRole("button", { name: /^Newsletter-Bot/ })).toBeVisible();
  });
});

test("Antwortet der Agent nicht, wartet die App und macht von selbst weiter", async ({ page }) => {
  await openApp(page);
  await page.route("**/api/setup", (route) => route.abort());
  await page.reload();
  await expect(page.getByRole("heading", { name: "Dein Agent antwortet gerade nicht" })).toBeVisible();

  await page.unroute("**/api/setup");
  await expect(tabs(page)).toHaveCount(1);
});
