import type { Page } from "@playwright/test";
import { OTHER_PC_PORT, OTHER_PC_URL } from "./support/addresses";
import { startBackend } from "./support/backend";
import { expect, openApp, send, tabs, test as base } from "./support/harness";
import type { Program } from "./support/process";

type OtherPc = Program & { code: () => Promise<string> };

/** Auf einem zweiten PC läuft ein eigener Agent. Erreichbar ist er nur über das nachgestellte Tailscale-Netz. */
const test = base.extend<{ otherPc: OtherPc }>({
  ignoreHTTPSErrors: true,
  otherPc: async ({ tailnet, backend: _first }, use) => {
    const options = { hasModelKey: true, hasName: true, accessCode: "", env: tailnet.env, port: OTHER_PC_PORT };
    const program = await startBackend(options);
    const code = async () => {
      const answer = await fetch(`${OTHER_PC_URL}/api/pcs/code`, { method: "POST" });
      return ((await answer.json()) as { code: string }).code;
    };
    await use({ ...program, code });
    await program.stop();
  },
});

const menuButton = (page: Page) => page.getByRole("button", { name: /PC wechseln$/ });
const message = (page: Page) => page.getByRole("textbox", { name: /^Nachricht an/ });

async function addOtherPc(page: Page, code: string) {
  await menuButton(page).click();
  await page.getByRole("button", { name: "PC hinzufügen" }).click();
  return fillDialog(page, code);
}

async function fillDialog(page: Page, code: string) {
  const dialog = page.getByRole("dialog", { name: "PC hinzufügen" });
  await expect(dialog.getByRole("button", { name: "localhost" })).toBeVisible();
  await dialog.getByLabel("Code vom anderen PC").fill(code);
  await dialog.getByLabel("Name").fill("Linux-PC");
  await dialog.getByRole("button", { name: "Verbinden", exact: true }).click();
  return dialog;
}

test("Mit einem kurzen Code kommt ein zweiter PC dazu, und jeder behält seine Chats und Entwürfe", async ({
  page,
  otherPc,
}) => {
  await openApp(page);
  await send(page, "Hallo Stand-PC");
  await expect(page.getByRole("main").getByText("Echo: Hallo Stand-PC")).toBeVisible();
  await message(page).fill("Entwurf am Stand-PC");

  // Zu finden ist der andere PC erst, wenn dort der Code zu sehen ist. Der offene Dialog merkt das von selbst.
  await menuButton(page).click();
  await page.getByRole("button", { name: "PC hinzufügen" }).click();
  await expect(page.getByText("Noch kein anderer PC gefunden.")).toBeVisible();
  const code = await otherPc.code();
  const dialog = await fillDialog(page, code === "000000" ? "000001" : "000000");
  await expect(dialog.getByRole("alert")).toContainText("stimmt nicht oder ist abgelaufen");
  await dialog.getByLabel("Code vom anderen PC").fill(code);
  await dialog.getByRole("button", { name: "Verbinden", exact: true }).click();

  await expect(menuButton(page)).toContainText("Linux-PC");
  await expect(message(page)).toHaveValue("");
  await expect(page.getByText("Hallo Stand-PC")).toHaveCount(0);
  await send(page, "Hallo Linux-PC");
  await expect(page.getByRole("main").getByText("Echo: Hallo Linux-PC")).toBeVisible();
  await message(page).fill("Entwurf am Linux-PC");

  await menuButton(page).click();
  await page.getByRole("button", { name: /^Dieser PC/ }).click();
  await expect(menuButton(page)).toContainText("Dieser PC");
  await expect(message(page)).toHaveValue("Entwurf am Stand-PC");
  await expect(page.getByRole("main").getByText("Echo: Hallo Stand-PC")).toBeVisible();
  await expect(tabs(page)).toHaveCount(1);

  // Beim zweiten Mal reicht ein Klick.
  await menuButton(page).click();
  await page.getByRole("button", { name: /^Linux-PC/ }).click();
  await expect(message(page)).toHaveValue("Entwurf am Linux-PC");
  await expect(page.getByRole("main").getByText("Echo: Hallo Linux-PC")).toBeVisible();
});

test("Geht der PC aus, sagt die App es, und der eigene ist einen Klick entfernt", async ({ page, otherPc }) => {
  await openApp(page);
  await addOtherPc(page, await otherPc.code());
  await expect(menuButton(page)).toContainText("Linux-PC");
  await message(page).fill("Noch nicht abgeschickt");

  await otherPc.stop();
  const away = page.getByRole("heading", { name: "Linux-PC antwortet nicht" });
  await expect(away).toBeVisible({ timeout: 30_000 });
  await page.reload();
  await expect(away).toBeVisible();
  await page.getByRole("button", { name: "Zu diesem PC wechseln" }).click();
  await expect(menuButton(page)).toContainText("Dieser PC");

  await menuButton(page).click();
  await expect(page.getByRole("button", { name: /^Linux-PC\s*Nicht erreichbar/ })).toBeVisible();
  await page.keyboard.press("Escape");

  // Entfernen geht in den Einstellungen.
  await page.getByRole("button", { name: "Einstellungen", exact: true }).click();
  await page.getByRole("button", { name: "Geräte", exact: true }).click();
  page.once("dialog", (question) => void question.accept());
  await page.getByRole("button", { name: "Linux-PC entfernen" }).click();
  await expect(page.getByText("Linux-PC")).toHaveCount(0);
});

test("Ein neuer Zugangscode sperrt den anderen PC aus, ein zweites Fenster zieht beim Wechsel mit", async ({
  page,
  otherPc,
}) => {
  await openApp(page);
  const second = await page.context().newPage();
  await openApp(second);
  await addOtherPc(page, await otherPc.code());
  await expect(menuButton(page)).toContainText("Linux-PC");
  await expect(menuButton(second)).toContainText("Linux-PC");

  // Auch von hier aus lässt sich der Code für einen dritten PC zeigen.
  await page.getByRole("button", { name: "Einstellungen", exact: true }).click();
  await page.getByRole("button", { name: "Geräte", exact: true }).click();
  await page.getByRole("button", { name: "Code anzeigen" }).click();
  await expect(page.getByText(/^\d{6}$/)).toBeVisible();

  await fetch(`${OTHER_PC_URL}/api/phone/code`, { method: "POST" });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Linux-PC lässt dich nicht mehr herein" })).toBeVisible();
  await page.getByRole("button", { name: "Zu diesem PC wechseln" }).click();
  await expect(menuButton(page)).toContainText("Dieser PC");
});
