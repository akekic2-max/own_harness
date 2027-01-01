import type { Page } from "@playwright/test";
import { call, invite, openAs } from "./support/people";
import { expect, rail, test } from "./support/harness";

const ADMIN = "admin-code";

test.use({ accessCode: ADMIN });

const openMenu = (page: Page) => page.getByRole("button", { name: /Workspace wechseln$/ }).click();

test("Im Menü am Namen den Workspace einer anderen Person ansehen und zurückkehren", async ({
  browser,
}) => {
  await call(ADMIN, "PUT", "/setup/finished");
  const mia = await invite(ADMIN, "Mia", "Texter");
  const jonas = await invite(ADMIN, "Jonas", "Nils");
  await call(jonas.code, "POST", "/agents", {
    name: "Romy",
    tagline: "Antwortet auf Kommentare",
    color: "#9333ea",
    instructions: "Du bist Romy und hilfst im Marketing.",
  });
  const bots = await call<{ id: string; name: string }[]>(ADMIN, "GET", "/people/bots");
  const nils = bots.find((bot) => bot.name === "Nils")?.id;
  await call(jonas.code, "POST", `/agents/${nils}/goals`, {
    title: "Mehr Anmeldungen",
    desired_outcome: "300 Anmeldungen",
    next_step: "Zahlen ansehen",
  });

  const page = await openAs(browser, mia.code);
  // Die Freigabe kommt erst, wenn Mia die App schon offen hat.
  await expect(page.getByRole("textbox", { name: "Nachricht an Texter" })).toBeVisible();
  await call(ADMIN, "PUT", `/people/bots/${nils}`, { person_ids: [mia.id] });
  await openMenu(page);
  await expect(page.getByRole("button", { name: /Mia Dein Workspace/ })).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("button", { name: "Person einladen" })).toHaveCount(0);
  await page.getByRole("button", { name: /Jonas 2 Bots, 1 für dich freigegeben/ }).click();

  // Man sieht die Bots, aber nur der freigegebene lässt sich öffnen. Chats und Freigaben fehlen.
  await expect(page.getByRole("heading", { name: "Workspace von Jonas" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Jonas, Du bist Mia/ })).toBeVisible();
  await expect(page.getByText("Nur für Jonas")).toHaveCount(1);
  await expect(rail(page).getByRole("button", { name: "Freigaben" })).toHaveCount(0);

  // Ein Ziel öffnet sich direkt. Danach führt „Übersicht“ wieder zu Jonas.
  await page.getByRole("button", { name: /Mehr Anmeldungen/ }).click();
  await expect(page.getByRole("heading", { name: "Mehr Anmeldungen" })).toBeVisible();
  await rail(page).getByRole("button", { name: "Übersicht" }).click();
  await expect(page.getByRole("heading", { name: "Workspace von Jonas" })).toBeVisible();

  await page.getByRole("button", { name: "Zu meinem Workspace" }).click();
  await expect(page.getByRole("textbox", { name: "Nachricht an Texter" })).toBeVisible();

  // Der freigegebene Bot öffnet sich im eigenen Workspace.
  await openMenu(page);
  await page.getByRole("button", { name: /Jonas 2 Bots/ }).click();
  await page.getByRole("button", { name: "Chat mit Nils öffnen" }).click();
  await expect(page.getByRole("textbox", { name: "Nachricht an Nils" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Mia, .*wechseln$/ })).toBeVisible();

  // Verliert Jonas den Zugang, während Mia zusieht, landet Mia wieder bei sich.
  await openMenu(page);
  await page.getByRole("button", { name: /Jonas 2 Bots/ }).click();
  await expect(page.getByRole("heading", { name: "Workspace von Jonas" })).toBeVisible();
  await call(ADMIN, "DELETE", `/people/${jonas.id}`);
  await expect(page.getByRole("heading", { name: "Workspace von Jonas" })).toHaveCount(0, { timeout: 25_000 });
  await expect(page.getByRole("button", { name: /^Mia, .*wechseln$/ })).toBeVisible();
});

test("Ein Admin kommt aus dem Menü zum Einladen", async ({ browser }) => {
  await call(ADMIN, "PUT", "/setup/finished");
  const page = await openAs(browser, ADMIN);
  await openMenu(page);
  await page.getByRole("button", { name: "Person einladen" }).click();
  await expect(page.getByRole("heading", { name: "Personen" })).toBeVisible();
});
