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

const menuButton = (page: Page) => page.getByRole("button", { name: /: PC wechseln$/ });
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
  await dialog.getByLabel("Name").fill("Werkstatt-PC");
  await dialog.getByRole("button", { name: "Verbinden", exact: true }).click();
  return dialog;
}

test("Mit einem kurzen Code kommt ein zweiter PC dazu, und jeder behält seine Chats und Entwürfe", async ({
  page,
  otherPc,
}) => {
  await openApp(page);
  await send(page, "Hallo Laptop");
  await expect(page.getByRole("main").getByText("Echo: Hallo Laptop")).toBeVisible();
  await message(page).fill("Entwurf am Laptop");

  // Zu finden ist der andere PC erst, wenn dort der Code zu sehen ist. Der offene Dialog merkt das von selbst.
  await menuButton(page).click();
  await page.getByRole("button", { name: "PC hinzufügen" }).click();
  await expect(page.getByText("Noch kein anderer PC gefunden.")).toBeVisible();
  const code = await otherPc.code();
  const dialog = await fillDialog(page, code === "000000" ? "000001" : "000000");
  await expect(dialog.getByRole("alert")).toContainText("stimmt nicht oder ist abgelaufen");
  await dialog.getByLabel("Code vom anderen PC").fill(code);
  await dialog.getByRole("button", { name: "Verbinden", exact: true }).click();

  await expect(menuButton(page)).toContainText("Werkstatt-PC");
  await expect(message(page)).toHaveValue("");
  await expect(page.getByText("Hallo Laptop")).toHaveCount(0);
  await send(page, "Hallo Werkstatt-PC");
  await expect(page.getByRole("main").getByText("Echo: Hallo Werkstatt-PC")).toBeVisible();
  await message(page).fill("Entwurf am Werkstatt-PC");

  await menuButton(page).click();
  await page.getByRole("button", { name: /^Dieser PC/ }).click();
  await expect(menuButton(page)).toContainText("Dieser PC");
  await expect(message(page)).toHaveValue("Entwurf am Laptop");
  await expect(page.getByRole("main").getByText("Echo: Hallo Laptop")).toBeVisible();
  await expect(tabs(page)).toHaveCount(1);

  // Beim zweiten Mal reicht ein Klick.
  await menuButton(page).click();
  await page.getByRole("button", { name: /^Werkstatt-PC/ }).click();
  await expect(message(page)).toHaveValue("Entwurf am Werkstatt-PC");
  await expect(page.getByRole("main").getByText("Echo: Hallo Werkstatt-PC")).toBeVisible();
});

test("Geht der PC aus, sagt die App es, und der eigene ist einen Klick entfernt", async ({ page, otherPc }) => {
  await openApp(page);
  await addOtherPc(page, await otherPc.code());
  await expect(menuButton(page)).toContainText("Werkstatt-PC");
  await message(page).fill("Noch nicht abgeschickt");

  await otherPc.stop();
  const away = page.getByRole("heading", { name: "Werkstatt-PC antwortet nicht" });
  await expect(away).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Erneut versuchen" })).toBeVisible();
  await page.reload();
  await expect(away).toBeVisible();
  await page.getByRole("button", { name: "Zu diesem PC wechseln" }).click();
  await expect(menuButton(page)).toContainText("Dieser PC");

  await menuButton(page).click();
  await expect(page.getByRole("button", { name: /^Werkstatt-PC\s*Nicht erreichbar/ })).toBeVisible();
  await page.keyboard.press("Escape");

  // Entfernen geht in den Einstellungen.
  await page.getByRole("button", { name: "Einstellungen", exact: true }).click();
  await page.getByRole("button", { name: "Geräte", exact: true }).click();
  page.once("dialog", (question) => void question.accept());
  await page.getByRole("button", { name: "Werkstatt-PC entfernen" }).click();
  await expect(page.getByText("Werkstatt-PC")).toHaveCount(0);
});

test("Ein neuer Zugangscode sperrt den anderen PC aus, ein zweites Fenster zieht beim Wechsel mit", async ({
  page,
  otherPc,
}) => {
  await openApp(page);
  const second = await page.context().newPage();
  await openApp(second);
  await addOtherPc(page, await otherPc.code());
  await expect(menuButton(page)).toContainText("Werkstatt-PC");
  await expect(menuButton(second)).toContainText("Werkstatt-PC");

  // Auch von hier aus lässt sich der Code für einen dritten PC zeigen.
  await page.getByRole("button", { name: "Einstellungen", exact: true }).click();
  await page.getByRole("button", { name: "Geräte", exact: true }).click();
  await expect(page.getByText("Der Code hier gilt für Werkstatt-PC.")).toBeVisible();
  await page.getByRole("button", { name: "Code anzeigen" }).click();
  await expect(page.getByText(/^\d{6}$/)).toBeVisible();

  await fetch(`${OTHER_PC_URL}/api/phone/code`, { method: "POST" });
  const locked = page.getByRole("heading", { name: "Werkstatt-PC lässt dich nicht mehr herein" });
  await expect(locked).toBeVisible({ timeout: 30_000 });
  await page.reload();
  await expect(locked).toBeVisible();

  // Der PC ist schon gewählt und behält seinen Namen. Es fehlt nur der neue Code.
  await page.getByRole("button", { name: "PC hinzufügen" }).click();
  const dialog = page.getByRole("dialog", { name: "PC hinzufügen" });
  await expect(dialog.getByLabel("Name")).toHaveValue("Werkstatt-PC");
  await dialog.getByLabel("Code vom anderen PC").fill(await otherPc.code());
  await dialog.getByRole("button", { name: "Verbinden", exact: true }).click();
  await expect(menuButton(page)).toContainText("Werkstatt-PC");
  await expect(locked).toBeHidden();

});

test.describe("Hier fehlt noch die Einrichtung", () => {
  test.use({ hasModelKey: false });

  test("Auch dann kommt man zum anderen PC zurück, selbst wenn er gar nicht antwortet", async ({ page, otherPc }) => {
    const code = await otherPc.code();
    const { access_code } = await (
      await fetch(`${OTHER_PC_URL}/api/pair`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      })
    ).json();
    await page.goto("/");
    await page.evaluate((code) => {
      const pc = { url: "https://localhost:8443", code, fileToken: "" };
      localStorage.setItem("connection", JSON.stringify(pc));
      localStorage.setItem("pcs", JSON.stringify([{ ...pc, name: "Werkstatt-PC" }]));
    }, access_code);
    await openApp(page);
    await menuButton(page).click();
    await page.getByRole("button", { name: /^Dieser PC/ }).click();
    await expect(page.getByRole("heading", { name: "Welche KI sollen die Bots nutzen?" })).toBeVisible();

    // Ein ausgeschalteter PC lehnt nicht ab, er schweigt. Auch das merkt die App bald.
    await page.route("https://localhost:8443/**", () => {});
    await menuButton(page).click();
    await page.getByRole("button", { name: /^Werkstatt-PC/ }).click();
    await expect(page.getByRole("heading", { name: "Werkstatt-PC antwortet nicht" })).toBeVisible();
    await page.unroute("https://localhost:8443/**");
    await expect(menuButton(page)).toContainText("Test");
  });
});
