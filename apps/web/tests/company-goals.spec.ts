import type { Browser, Page } from "@playwright/test";
import { expect, rail, test } from "./support/harness";
import { call, invite, openAs } from "./support/people";

const ADMIN = "admin-code";

test.use({ accessCode: ADMIN });

/** Öffnet die Ziele in einem eigenen Browser, so wie die Person sie sieht. */
async function openGoals(browser: Browser, code: string): Promise<Page> {
  const page = await openAs(browser, code);
  await rail(page).getByRole("button", { name: /Ziele/ }).click();
  return page;
}

test("Vorschlagen, starten und zustimmen: ein Ziel mit Bots von drei Personen", async ({
  browser,
  model,
}) => {
  await call(ADMIN, "PUT", "/setup/finished");
  const { code: mia } = await invite(ADMIN, "Mia", "Texter");
  const { code: ben } = await invite(ADMIN, "Ben", "Zahlen");

  // Mia schlägt vor. Die KI fällt aus, das Ziel lässt sich trotzdem anlegen.
  const miaPage = await openGoals(browser, mia);
  await miaPage.getByRole("button", { name: "Neues Ziel" }).click();
  await miaPage.getByRole("textbox", { name: "Was soll erreicht werden?" }).fill("Mehr Anmeldungen");
  await miaPage.getByRole("button", { name: "Weiter", exact: true }).click();
  await miaPage.getByRole("button", { name: "Selbst ausfüllen" }).click();
  await miaPage.getByLabel("Als Nächstes").fill("Zahlen ansehen");
  await miaPage.getByLabel("Wert heute").fill("2,0");
  await miaPage.getByLabel("Zielwert").fill("2,2");
  await miaPage.getByLabel("Einheit").fill("%");
  await miaPage.getByRole("button", { name: "Vorschlagen" }).click();
  await expect(miaPage.getByText("Ein Admin wählt die Bots aus")).toBeVisible();
  await expect(miaPage.getByText("Ziel 2,2 %")).toBeVisible();
  await expect(miaPage.getByRole("button", { name: "Ziel starten" })).toHaveCount(0);

  // Der Admin nimmt den Vorschlag der KI an und startet.
  const bots = await call<{ id: string; name: string }[]>(ADMIN, "GET", "/people/bots");
  const idOf = (name: string) => bots.find((bot) => bot.name === name)?.id;
  const adminPage = await openGoals(browser, ADMIN);
  await adminPage.getByRole("button", { name: "Ansehen" }).click();
  model.willReply(
    JSON.stringify({
      bots: [
        { id: idOf("Texter"), aufgabe: "Anzeigen schreiben", koordiniert: true },
        { id: idOf("Zahlen"), aufgabe: "Rate messen", koordiniert: false },
      ],
    }),
  );
  await adminPage.getByRole("button", { name: "Passende Bots vorschlagen" }).click();
  await expect(adminPage.getByLabel("Aufgabe von Zahlen")).toHaveValue("Rate messen");
  await adminPage.getByRole("button", { name: "Ziel starten" }).click();
  await expect(adminPage.getByText("Wartet auf das Ja von Ben")).toBeVisible();

  // Ben entscheidet für seinen Bot. Mia sieht es, kann aber nicht für ihn entscheiden.
  const benPage = await openGoals(browser, ben);
  await benPage.getByRole("button", { name: "Ansehen" }).click();
  await expect(benPage.getByText("Soll Zahlen an diesem Ziel mitarbeiten?")).toBeVisible();
  await benPage.getByRole("button", { name: "Mitarbeiten lassen" }).click();
  await expect(benPage.getByText("Fängt gleich an").first()).toBeVisible();
  await expect(benPage.getByRole("button", { name: "Löschen", exact: true })).toHaveCount(0);
  await expect(benPage.getByRole("button", { name: "Mitarbeiten lassen" })).toHaveCount(0);
});
