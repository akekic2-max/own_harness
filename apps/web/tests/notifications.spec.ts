import { expect, openApp, send, sidebar, test } from "./support/harness";

// Der kleine Browser, den Playwright sonst nimmt, kennt keine Mitteilungen.
test.use({ channel: "chromium" });

test("Die App lässt sich auf dem Home-Bildschirm ablegen", async ({ page }) => {
  await openApp(page);
  const client = await page.context().newCDPSession(page);
  const { installabilityErrors } = await client.send("Page.getInstallabilityErrors");
  // Jeder Test läuft in einem privaten Fenster. Dort geht es nie, der Rest muss stimmen.
  const problems = installabilityErrors.map((error) => error.errorId);
  expect(problems.filter((id) => id !== "in-incognito")).toEqual([]);
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
});

// Der Dienst von Google oder Apple ist im Test nicht erreichbar. Der Browser bekommt die Mitteilung deshalb
// direkt, ab da läuft alles echt.
test("Eine Mitteilung erscheint und öffnet den richtigen Chat", async ({ page, context }) => {
  await context.grantPermissions(["notifications"]);
  await openApp(page);
  await send(page, "Newsletter planen");
  await expect(page.getByRole("main").getByText("Echo: Newsletter planen")).toBeVisible();
  const { tabs } = JSON.parse((await page.evaluate(() => localStorage.getItem("tabs"))) ?? "{}");
  const { agentId, chatId } = tabs[0];
  await sidebar(page).getByRole("button", { name: /Visuals-Agent/ }).first().click();
  await expect(page.getByRole("main").getByText("Echo: Newsletter planen")).toBeHidden();

  const worker = context.waitForEvent("serviceworker");
  const client = await context.newCDPSession(page);
  const registered = new Promise<string>((resolve) =>
    client.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
      if (registrations[0]) resolve(registrations[0].registrationId);
    }),
  );
  await client.send("ServiceWorker.enable");
  await page.evaluate(async () => {
    await navigator.serviceWorker.register("/notifications.js");
    // „ready“ meldet sich schon, während er noch startet. Eine Mitteilung ginge dann verloren.
    const { active } = await navigator.serviceWorker.ready;
    while (active!.state !== "activated") await new Promise((resolve) => setTimeout(resolve, 20));
  });
  const note = {
    title: "Kampagnen-Agent",
    text: "Wartet auf deine Freigabe: Newsletter senden",
    place: { agentId, chatId, groupId: null },
  };
  await client.send("ServiceWorker.deliverPushMessage", {
    origin: new URL(page.url()).origin,
    registrationId: await registered,
    data: JSON.stringify(note),
  });
  const background = await worker;
  const shown = () =>
    background.evaluate(async () => {
      const scope = self as unknown as { registration: ServiceWorkerRegistration };
      return (await scope.registration.getNotifications()).map(({ title, body }) => ({ title, body }));
    });
  await expect.poll(shown).toEqual([{ title: note.title, body: note.text }]);

  // Antippen kann man eine Mitteilung im Test nicht, aber auslösen, was danach passiert.
  await background.evaluate(`registration.getNotifications().then(([notification]) => {
    dispatchEvent(new NotificationEvent("notificationclick", { notification }));
  })`);
  await expect(page.getByRole("main").getByText("Echo: Newsletter planen")).toBeVisible();
});

test("War die App zu, öffnet die Mitteilung sie mit dem richtigen Chat", async ({ page }) => {
  await openApp(page);
  await send(page, "Newsletter planen");
  await expect(page.getByRole("main").getByText("Echo: Newsletter planen")).toBeVisible();
  const { tabs } = JSON.parse((await page.evaluate(() => localStorage.getItem("tabs"))) ?? "{}");
  await sidebar(page).getByRole("button", { name: /Visuals-Agent/ }).first().click();
  await expect(page.getByRole("main").getByText("Echo: Newsletter planen")).toBeHidden();

  const { agentId, chatId } = tabs[0];
  await page.goto(`/?open=${encodeURIComponent(JSON.stringify({ agentId, chatId, groupId: null }))}`);
  await expect(page.getByRole("main").getByText("Echo: Newsletter planen")).toBeVisible();
  expect(new URL(page.url()).search).toBe("");
});

test("Wer Mitteilungen ablehnt, erfährt, wo er sie erlauben kann", async ({ page }) => {
  await page.addInitScript(() => {
    Notification.requestPermission = async () => "denied";
  });
  await openApp(page);
  await page.getByRole("button", { name: "Einstellungen", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Einstellungen" });
  await dialog.getByRole("button", { name: "Mitteilungen" }).click();
  await dialog.getByRole("button", { name: "Einschalten" }).click();
  await expect(dialog.getByRole("alert")).toContainText("gesperrt");
});
