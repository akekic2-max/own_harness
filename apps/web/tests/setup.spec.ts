import { MODEL_KEY } from "./support/fakeModel";
import { FakeOpenAI } from "./support/fakeOpenAI";
import { expect, openApp, rail, send, sidebar, tabs, test } from "./support/harness";

test.describe("Erster Start", () => {
  test.use({ hasModelKey: false });

  test("führt von der Begrüßung bis zur ersten Aufgabe des eigenen Bots", async ({ page, model }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Los geht’s" }).click();
    await page.getByRole("button", { name: "Verbinden", exact: true }).click();
    await page.getByRole("button", { name: "OpenCode" }).click();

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

  test("lehnt OpenAI ein Konto ab, geht es mit einem anderen weiter", async ({ page }) => {
    const openai = new FakeOpenAI();
    await openai.start();
    openai.account = { clientId: "oaiapp_erstes", refused: true };
    await page.goto("/");
    await page.getByRole("button", { name: "Los geht’s" }).click();
    await page.getByRole("button", { name: "Verbinden", exact: true }).click();
    await page.getByRole("button", { name: "ChatGPT-Abo" }).click();
    await page.getByRole("button", { name: "Mit ChatGPT fortfahren" }).click();
    await expect(page.getByText(/OpenAI hat dieses Konto abgelehnt/)).toBeVisible();

    await page.getByRole("button", { name: "Von ChatGPT abmelden" }).click();
    await expect(page.getByText(/OpenAI hat dieses Konto abgelehnt/)).toBeHidden();
    openai.account = { clientId: "oaiapp_zweites", refused: false };
    await page.getByRole("button", { name: "Mit ChatGPT fortfahren" }).click();
    await expect(page.getByLabel("Standardmodell")).toHaveValue("gpt-6.2-sol");
    await expect(page.getByRole("button", { name: "Von ChatGPT abmelden" })).toBeVisible();
    await openai.stop();
  });

  test("geht auch nur mit dem ChatGPT-Abo, samt Werkzeugen des Bots", async ({ page }) => {
    const openai = new FakeOpenAI();
    await openai.start();
    await page.goto("/");
    await page.getByRole("button", { name: "Los geht’s" }).click();
    await page.getByRole("button", { name: "Verbinden", exact: true }).click();
    await page.getByRole("button", { name: "ChatGPT-Abo" }).click();
    await page.getByRole("button", { name: "Mit ChatGPT fortfahren" }).click();
    await expect(page.getByLabel("Standardmodell")).toHaveValue("gpt-6.2-sol");
    await page.getByRole("button", { name: "Testen und weiter" }).click();

    // Beim neuen Bot ist das gewählte Abo schon eingestellt.
    await page.getByRole("button", { name: "Bot anlegen" }).click();
    openai.willReply(
      JSON.stringify({ questions: ["Für wen?"] }),
      JSON.stringify({
        name: "Notiz-Bot",
        tagline: "Merkt sich Notizen",
        tagline_en: "Remembers notes",
        instructions: "# Notiz-Bot\n\nDu merkst dir Notizen.",
      }),
    );
    await page
      .getByRole("textbox", { name: "Was soll der Bot für dich tun?" })
      .fill("Er merkt sich alles, was ich ihm sage.");
    await page.getByRole("button", { name: "Weiter", exact: true }).click();
    await page.getByRole("textbox", { name: "Für wen?" }).fill("Für mich");
    await page.getByRole("button", { name: "Entwurf erstellen" }).click();
    await page.getByRole("button", { name: "Bot erstellen" }).click();
    await page.getByRole("button", { name: "Fertig", exact: true }).click();
    await page.getByRole("button", { name: "Erste Aufgabe geben" }).click();

    // Der Bot liest wirklich eine Datei und bekommt ihren Inhalt zurück.
    openai.willReply({ tool: "read_file", args: { file_path: "/instructions.md" } });
    await send(page, "Was ist deine Aufgabe?");
    await expect(page.getByRole("main").getByText(/Werkzeug sagt: .*Du merkst dir Notizen/)).toBeVisible();

    await page.getByRole("button", { name: "Einstellungen", exact: true }).click();
    await page.getByRole("button", { name: "Von ChatGPT abmelden" }).click();
    await expect(page.getByRole("button", { name: "Mit ChatGPT fortfahren" })).toBeVisible();
    expect(openai.signedOut).toBe(true);
    await openai.stop();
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

test.describe("Ohne Namen", () => {
  test.use({ hasName: false });

  test("fragt die App danach, und in den Einstellungen lässt er sich ändern", async ({ page }) => {
    await page.goto("/");
    await page.getByLabel("Dein Name").fill("Mia");
    await page.getByRole("button", { name: "Weiter", exact: true }).click();
    await rail(page).getByRole("button", { name: "Mia: Einstellungen öffnen" }).click();
    await page.getByRole("button", { name: "Profil", exact: true }).click();
    await page.getByLabel("Dein Name").fill("Mia Berg");
    await page.getByRole("button", { name: "Speichern" }).click();
    await expect(page.getByText("Gespeichert")).toBeVisible();
    await expect(rail(page).getByRole("button", { name: "Mia Berg: Einstellungen öffnen" })).toBeVisible();

    // Nach dem Neuladen fragt niemand noch einmal.
    await openApp(page);
    await expect(rail(page).getByRole("button", { name: "Mia Berg: Einstellungen öffnen" })).toBeVisible();
  });
});
